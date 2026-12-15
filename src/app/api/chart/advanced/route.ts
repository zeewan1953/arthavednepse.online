import {
  getNepse,
  cached,
  safeNepseCall,
  resolveSecurityId,
  getPriceHistoryById,
} from "@/lib/nepse";
import { getIndexDaily, getCandlesFromDb, getIntradayCandles } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Advanced chart data for the dashboard chart.
 *
 * Real data only. Each answer states where the bars came from. When a provider
 * path fails or has too few bars, the route returns no_data with the reason
 * instead of inventing candles.
 *
 * GET /api/chart/advanced?symbol=NEPSE&resolution=5&from=1700000000&to=...
 */

type Bar = { t: number; o: number; h: number; l: number; c: number; v: number };

/**
 * The shared NEPSE client keeps one auth token. A 401 means that token is dead,
 * so drop the client and sign in again before one retry.
 */
async function withFreshClient<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (!/401|Unauthorized/i.test((e as Error).message ?? "")) throw e;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    delete (globalThis as any).__nepseClient;
    return await fn();
  }
}

const INTRADAY = new Set(["1", "5", "15", "60"]);
const DAILY = new Set(["D", "W", "M"]);

const isIndex = (s: string) => s === "NEPSE" || s === "NEPSE INDEX" || s === "NEPSE:INDEX";

const dayKey = (ts: number) => {
  const d = new Date(ts * 1000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** Group one-minute index points into real OHLC candles of `minutes`. */
function bucket(points: Array<[number, number]>, minutes: number): Bar[] {
  const size = minutes * 60;
  const out = new Map<number, Bar>();
  for (const [t, value] of points) {
    if (!Number.isFinite(t) || !Number.isFinite(value) || value <= 0) continue;
    const key = Math.floor(t / size) * size;
    const cur = out.get(key);
    if (!cur) out.set(key, { t: key, o: value, h: value, l: value, c: value, v: 0 });
    else {
      cur.h = Math.max(cur.h, value);
      cur.l = Math.min(cur.l, value);
      cur.c = value;
    }
  }
  return [...out.values()].sort((a, b) => a.t - b.t);
}

/** Aggregate daily bars into weekly (Monday start) or monthly bars. */
function aggregate(bars: Bar[], resolution: "W" | "M"): Bar[] {
  const out = new Map<string, Bar>();
  const order: string[] = [];
  for (const b of bars) {
    const d = new Date(b.t * 1000);
    let key: string;
    if (resolution === "M") {
      key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
    } else {
      const day = (d.getUTCDay() + 6) % 7; // Monday = 0
      const monday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day));
      key = monday.toISOString().slice(0, 10);
    }
    const cur = out.get(key);
    if (!cur) {
      out.set(key, { ...b });
      order.push(key);
    } else {
      cur.h = Math.max(cur.h, b.h);
      cur.l = Math.min(cur.l, b.l);
      cur.c = b.c;
      cur.v += b.v;
    }
  }
  return order.map((k) => out.get(k)!).sort((a, b) => a.t - b.t);
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const symbol = (url.searchParams.get("symbol") ?? "NEPSE").toUpperCase().trim();
  const resolution = url.searchParams.get("resolution") ?? "D";
  const from = parseInt(url.searchParams.get("from") ?? "0", 10) || 0;
  const to = parseInt(url.searchParams.get("to") ?? "0", 10) || Math.floor(Date.now() / 1000) + 86400;

  const notes: string[] = [];
  let bars: Bar[] = [];
  let source = "none";

  try {
    if (INTRADAY.has(resolution)) {
      const minutes = parseInt(resolution, 10);

      if (isIndex(symbol)) {
        // NEPSE has no stored intraday candles today; the official index graph
        // is the real intraday source and it is live-only (today's session).
        const dbBars = await getIntradayCandles("NEPSE", from, to, 5000).catch(() => []);
        if (dbBars.length > 0) {
          bars = dbBars.map((b) => ({ t: b.ts, o: b.open, h: b.high, l: b.low, c: b.close, v: b.volume ?? 0 }));
          source = "nepse intraday_candles";
        } else {
          try {
            const points = await cached("index-graph-adv", 15_000, () =>
              withFreshClient(() =>
                safeNepseCall(() => getNepse().getNepseIndexDailyGraph(), "Index graph"),
              ),
            );
            const clean = (Array.isArray(points) ? points : []) as Array<[number, number]>;
            if (clean.length >= 2) {
              bars = bucket(clean, minutes);
              source = "nepse index graph";
              notes.push("NEPSE index graph is today's session only and carries no volume.");
            } else {
              notes.push("NEPSE index graph returned no points.");
            }
          } catch (e) {
            notes.push(`NEPSE index graph unavailable: ${(e as Error).message}`);
          }
        }
      } else {
        const dbBars = await getIntradayCandles(symbol, from, to, 5000).catch(() => []);
        if (dbBars.length > 0) {
          bars = dbBars.map((b) => ({ t: b.ts, o: b.open, h: b.high, l: b.low, c: b.close, v: b.volume ?? 0 }));
          source = "nepse intraday_candles";
        } else {
          notes.push(
            "No intraday candles are stored for this symbol. NEPSE does not publish stock intraday OHLC, so only daily candles are available.",
          );
        }
      }
    } else if (DAILY.has(resolution)) {
      if (isIndex(symbol)) {
        const rows = await getIndexDaily("NEPSE Index", 400).catch(() => []);
        const usable = rows.filter((r) => r.open > 0 && r.high > 0 && r.low > 0 && r.close > 0);
        if (usable.length > 0) {
          bars = usable
            .map((r) => ({
              t: Math.floor(new Date(`${r.tradeDate}T00:00:00Z`).getTime() / 1000),
              o: r.open,
              h: r.high,
              l: r.low,
              c: r.close,
              v: 0,
            }))
            .sort((a, b) => a.t - b.t);
          source = "index_daily (saved daily archive)";
        } else {
          notes.push(
            `The NEPSE index daily archive has ${rows.length} day(s) with no genuine open price yet, so a daily candle cannot be drawn.`,
          );
        }
      } else {
        // Real provider history first, then the locally saved daily archive.
        try {
          const id = await resolveSecurityId(symbol);
          if (!id) throw new Error(`Security id not found for ${symbol}`);
          const history = await cached(`adv-hist:${symbol}`, 30_000, () =>
            safeNepseCall(() => getPriceHistoryById(id, 2000), `History ${symbol}`),
          );
          const content = ((history as { content?: unknown[] })?.content ?? []) as Array<{
            businessDate: string;
            openPrice: number;
            highPrice: number;
            lowPrice: number;
            closePrice: number;
            totalTradedQuantity: number;
          }>;
          const usable = content.filter(
            (c) => c && c.openPrice > 0 && c.highPrice > 0 && c.lowPrice > 0 && c.closePrice > 0,
          );
          if (usable.length > 0) {
            bars = usable
              .map((c) => ({
                t: Math.floor(new Date(c.businessDate).getTime() / 1000),
                o: c.openPrice,
                h: c.highPrice,
                l: c.lowPrice,
                c: c.closePrice,
                v: Number(c.totalTradedQuantity) || 0,
              }))
              .sort((a, b) => a.t - b.t);
            source = "nepse price history";
          }
        } catch (e) {
          notes.push(`NEPSE price history unavailable: ${(e as Error).message}`);
        }

        if (bars.length === 0) {
          const dbBars = await getCandlesFromDb(symbol, 2000).catch(() => []);
          if (dbBars.length > 0) {
            bars = dbBars
              .map((c) => ({
                t: Math.floor(new Date(c.tradeDate).getTime() / 1000),
                o: c.open,
                h: c.high,
                l: c.low,
                c: c.close,
                v: c.volume,
              }))
              .sort((a, b) => a.t - b.t);
            source = "stock_daily_ohlcv (saved daily archive)";
          }
        }
      }

      if (bars.length > 0 && (resolution === "W" || resolution === "M")) {
        const before = bars.length;
        bars = aggregate(bars, resolution);
        notes.push(`${resolution} bars are built by grouping ${before} real daily bars.`);
      }
    } else {
      return Response.json(
        { s: "no_data", bars: [], source: "none", notes: [`Unsupported resolution: ${resolution}`] },
        { status: 400 },
      );
    }
  } catch (e) {
    notes.push(`Data error: ${(e as Error).message}`);
  }

  // Keep only the requested window. Daily bars are whole days, so widen the
  // window by one session on each side before filtering.
  const filtered = bars.filter((b) => (from ? b.t + 86400 >= from : true) && b.t <= to);

  return Response.json({
    s: filtered.length > 0 ? "ok" : "no_data",
    symbol,
    resolution,
    source,
    notes,
    bars: filtered,
    first: filtered[0] ? dayKey(filtered[0].t) : null,
    last: filtered.length ? dayKey(filtered[filtered.length - 1].t) : null,
    fetchedAt: new Date().toISOString(),
  });
}
