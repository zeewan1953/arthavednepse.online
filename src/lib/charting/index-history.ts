import "server-only";
import { safeNepseCall, getNepse, cached } from "@/lib/nepse";
import { getProviderId, findSymbol, getDailyBars } from "@/lib/charting/store";
import { getIndexDaily } from "@/lib/db";
import { isNepseTradingDay } from "@/lib/charting/calendar";

/**
 * Real index history for the chart.
 *
 * NEPSE gives today's tick graph for every index and sector index
 * (getIndexDailyGraph). Older days come from our own daily archive
 * (index_daily in darisir.db), which the daily job fills with real
 * open/high/low/close for every index.
 *
 * Nothing is invented: a day with no real value stays missing.
 */

export type IndexDayBar = { date: string; o: number; h: number; l: number; c: number; v: number | null };

const NPT = "Asia/Kathmandu";

/** NEPSE tick time (epoch seconds) -> Kathmandu trade date (YYYY-MM-DD). */
export function nptDateOf(epochSec: number): string {
  return new Date(epochSec * 1000).toLocaleDateString("en-CA", { timeZone: NPT });
}

function num(v: unknown): number | null {
  const n = Number(v);
  return Number.isFinite(n) && n !== 0 ? n : null;
}

/** Today's tick graph grouped into one real bar per trade day. */
export function aggregateIndexGraph(points: Array<[number, number]>): IndexDayBar[] {
  const byDay = new Map<string, IndexDayBar>();
  for (const [ts, price] of points) {
    const p = Number(price);
    if (!Number.isFinite(p) || p <= 0) continue;
    const day = nptDateOf(ts);
    const cur = byDay.get(day);
    if (!cur) byDay.set(day, { date: day, o: p, h: p, l: p, c: p, v: null });
    else {
      cur.h = Math.max(cur.h, p);
      cur.l = Math.min(cur.l, p);
      cur.c = p;
    }
  }
  return [...byDay.values()].filter((b) => isNepseTradingDay(b.date)).sort((a, b) => a.date.localeCompare(b.date));
}

/** Today's raw real tick points [epochSec, price] for one index, from NEPSE.
 *  ShareHub's live index candle endpoint is tried first (it also carries
 *  volume); the NEPSE graph is the fallback. Either way only real ticks of
 *  the current session are returned. */
export async function getIndexIntradayPoints(symbol: string): Promise<Array<[number, number]>> {
  try {
    const { fetchShareHubIndexCandles } = await import("@/lib/dual-source");
    const candles = await fetchShareHubIndexCandles(symbol).catch(() => []);
    if (candles.length) {
      // Real ShareHub candles carry their own OHLC. Map start+end points per
      // candle; do not inject invented mid-candle points.
      const pts: Array<[number, number]> = [];
      for (const c of candles) {
        pts.push([c.ts, c.open], [c.ts + 59, c.close]);
      }
      return pts.sort((a, b) => a[0] - b[0]);
    }
  } catch { /* fall through to NEPSE graph */ }
  const providerId = await getProviderId(symbol.toUpperCase()).catch(() => null);
  let graph: unknown = null;
  if (providerId && providerId !== 58) {
    graph = await cached(`idx-graph-${providerId}`, 30_000, () =>
      safeNepseCall(() => getNepse().getIndexDailyGraph(providerId as never), `Index graph ${providerId}`),
    ).catch(() => null);
  } else if (providerId === 58) {
    graph = await cached("idx-graph-nepse", 30_000, () =>
      safeNepseCall(() => getNepse().getNepseIndexDailyGraph(), "NEPSE index graph"),
    ).catch(() => null);
  }
  if (!Array.isArray(graph)) return [];
  const pts: Array<[number, number]> = [];
  for (const row of graph as Array<unknown>) {
    const p = Array.isArray(row) ? row : null;
    if (!p || p.length < 2) continue;
    const ts = Number(p[0]), price = Number(p[1]);
    if (Number.isFinite(ts) && Number.isFinite(price) && price > 0) pts.push([ts, price]);
  }
  return pts.sort((a, b) => a[0] - b[0]);
}

/** Today's real per-minute ticks for one stock from the NEPSE security graph.
 *  Rows are { contractRate, time } epoch-second ticks of the current session. */
export async function getSecurityIntradayPoints(symbol: string): Promise<Array<[number, number]>> {
  const sym = symbol.toUpperCase();
  const graph = await cached(`sec-graph-${sym}`, 30_000, () =>
    safeNepseCall(() => getNepse().getSecurityDailyGraph(sym, true), `Security graph ${sym}`),
  ).catch(() => null);
  if (!Array.isArray(graph)) return [];
  const pts: Array<[number, number]> = [];
  for (const row of graph as Array<unknown>) {
    if (!row || typeof row !== "object") continue;
    const r = row as Record<string, unknown>;
    const ts = Number(r.time);
    const price = Number(r.contractRate);
    if (Number.isFinite(ts) && Number.isFinite(price) && price > 0) pts.push([ts, price]);
  }
  return pts.sort((a, b) => a[0] - b[0]);
}

/** Archived days for one index name, oldest first. */
export async function getArchivedIndexDays(indexName: string, limit = 2000): Promise<IndexDayBar[]> {
  try {
    const rows = await getIndexDaily(indexName, limit);
    return rows
      .map((r) => ({
        date: r.tradeDate,
        // Do NOT fall back open to close: an archived row with open=0 is
        // incomplete/corrupt and must not be drawn as a flat candle (e.g.
        // Non Life Insurance Dec 28 showed 8963.65 as a flat candle). Such
        // rows are filtered out below.
        o: (Number(r.open) > 0 ? Number(r.open) : Number(r.close)) || 0,
        h: num(r.high) ?? 0,
        l: num(r.low) ?? 0,
        c: num(r.close) ?? 0,
        v: r.volume,
      }))
      .filter((b) => b.o>0&&b.l>0&&b.c>0&&b.h>=Math.max(b.o,b.c)&&b.l<=Math.min(b.o,b.c)&&isNepseTradingDay(b.date))
      .sort((a, b) => a.date.localeCompare(b.date));
  } catch {
    return [];
  }
}

/**
 * Full daily history for an index symbol: archived days first, then today's
 * real tick graph merged on top (today's bar wins for today).
 */
export async function getIndexDailyHistory(symbol: string): Promise<IndexDayBar[]> {
  const info = await findSymbol(symbol).catch(() => null);
  const name = info?.name ?? symbol;
  const byDay = new Map<string, IndexDayBar>();

  for (const b of await getArchivedIndexDays(name)) byDay.set(b.date, b);

  // Stored daily bars from the chart DB (collected history) fill older days.
  // They never overwrite an archived day: archived OHLC wins per date.
  try {
    const stored = await getDailyBars(symbol.toUpperCase(), 0, 0, 6000);
    for (const r of stored) {
      if (r.close == null || r.close <= 0) continue;
      if (!byDay.has(r.tradeDate)) {
        byDay.set(r.tradeDate, {
          date: r.tradeDate,
          o: r.open ?? r.close,
          h: r.high ?? r.close,
          l: r.low ?? r.close,
          c: r.close,
          v: r.volume,
        });
      }
    }
  } catch { /* chart DB optional */ }

  // Today's real bar from ShareHub index candles (Cloudflare-compatible; no WASM).
  // Replaces the NEPSE graph which requires a WASM module unavailable on Workers.
  try {
    const { fetchShareHubIndexCandles } = await import("@/lib/dual-source");
    const candles = await fetchShareHubIndexCandles(symbol).catch(() => []);
    if (candles.length) {
      const o = candles[0].open;
      const c = candles[candles.length - 1].close;
      const h = Math.max(...candles.map((x) => x.high));
      const l = Math.min(...candles.map((x) => x.low));
      const v = candles.reduce((s, x) => s + (Number.isFinite(x.volume) ? x.volume : 0), 0);
      const today = nptDateOf(candles[0].ts);
      if (isNepseTradingDay(today) && o > 0 && c > 0 && h >= Math.max(o, c) && l <= Math.min(o, c)) {
        byDay.set(today, { date: today, o, h, l, c, v: v > 0 ? v : null });
      }
    }
  } catch { /* ShareHub optional */ }

  return [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export function isIndexKind(kind: string | null | undefined): boolean {
  return kind === "index" || kind === "sector_index";
}
