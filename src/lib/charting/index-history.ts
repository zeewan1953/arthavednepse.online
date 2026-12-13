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
        o: num(r.open) ?? num(r.close) ?? 0,
        h: num(r.high) ?? num(r.close) ?? 0,
        l: num(r.low) ?? num(r.close) ?? 0,
        c: num(r.close) ?? 0,
        v: null as number | null,
      }))
      .filter((b) => b.c > 0 && isNepseTradingDay(b.date))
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

  // Today's real graph from NEPSE (per-index graph; main index has its own call).
  const providerId = await getProviderId(symbol.toUpperCase()).catch(() => null);
  if (providerId && providerId !== 58) {
    const graph = await cached(`idx-graph-${providerId}`, 60_000, () =>
      safeNepseCall(() => getNepse().getIndexDailyGraph(providerId as never), `Index graph ${providerId}`),
    ).catch(() => null);
    if (Array.isArray(graph)) {
      for (const b of aggregateIndexGraph(graph as Array<[number, number]>)) byDay.set(b.date, b);
    }
  } else if (providerId === 58) {
    const graph = await cached("idx-graph-nepse", 60_000, () =>
      safeNepseCall(() => getNepse().getNepseIndexDailyGraph(), "NEPSE index graph"),
    ).catch(() => null);
    if (Array.isArray(graph)) {
      for (const b of aggregateIndexGraph(graph as Array<[number, number]>)) byDay.set(b.date, b);
    }
  }

  return [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export function isIndexKind(kind: string | null | undefined): boolean {
  return kind === "index" || kind === "sector_index";
}
