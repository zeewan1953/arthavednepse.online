import "server-only";

import { getDailyBars, oldestBarDate, newestBarDate, findSymbol, getCorporateActions, type BarRow } from "@/lib/charting/store";

import { getIntradayCandles, saveIntradayCandles } from "@/lib/db";

import { isNepseTradingDay } from "@/lib/charting/calendar";

import { isIndexKind, getIndexDailyHistory, getIndexIntradayPoints, getSecurityIntradayPoints } from "@/lib/charting/index-history";

import { getStockDailyDirect, getIndexDailyDirect } from "@/lib/charting/nepse-direct";

import { fetchShareHubRecentDaily } from "@/lib/dual-source";

import { aggregateRealIntraday, canFormDailyCandle, isNepseSessionMinute, mergeSessionBars, nptDayKey } from "@/lib/charting/intraday-calendar";

/**

 * Helpers for the TradingView UDF endpoints.

 *

 * Daily bars are stored once. Weekly and monthly bars are built here from the

 * same daily rows; the source is never asked for them.

 */

export const DAILY_RESOLUTIONS = ["1D", "D", "1W", "W", "1M", "M"] as const;

export const INTRADAY_RESOLUTIONS = ["1", "2", "3", "5", "10", "15", "30", "45", "60", "120", "240"] as const;

export type ChartResolution = "1" | "2" | "3" | "5" | "10" | "15" | "30" | "45" | "60" | "120" | "240" | "1D" | "1W" | "1M";

export function normalizeResolution(raw: string): ChartResolution | null {

  const r = raw.trim().toUpperCase();

  if (r === "1" || r === "1M") return r === "1" ? "1" : "1M";

  if (r === "2" || r === "3" || r === "5" || r === "10" || r === "15" || r === "30" || r === "45") return r as ChartResolution;

  if (r === "60" || r === "1H") return "60";

  // 2h/4h are NOT offered: the 4-hour NEPSE session has only two 2h buckets

  // and one 4h bucket; the store is only proven on session-anchored frames.

  if (r === "D" || r === "1D") return "1D";

  if (r === "W" || r === "1W") return "1W";

  if (r === "M") return "1M";

  return null;

}

export function isIntraday(res: ChartResolution): boolean {

  return res !== "1D" && res !== "1W" && res !== "1M";

}

export function intradayMinutes(res: ChartResolution): number {

  return res === "1D" || res === "1W" || res === "1M" ? 0 : Number(res);

}

/**

 * Aggregate 1-minute candles into `minutes`-sized session buckets.

 *

 * Buckets anchor to the NEPSE session open (11:00 NPT = 05:15 UTC), the same

 * way standard charts anchor intraday bars, so a 15m/30m/1h bar never starts

 * mid-session at a calendar-hour boundary and never crosses days. Epoch

 * bucketing (floor(ts/size)) would misalign by 45 minutes because NPT is

 * UTC+5:45 — that is fixed here by offsetting before flooring.

 */

export function aggregateIntraday(rows: { ts: number; open: number; high: number; low: number; close: number; volume: number | null }[], minutes: number): AggBar[] {

  return aggregateRealIntraday(rows, minutes);

}

/** UDF daily bar time: 00:00 UTC of the trade date. */

export function barTime(tradeDate: string): number {

  return Math.floor(Date.parse(`${tradeDate}T00:00:00Z`) / 1000);

}

export type AggBar = { t: number; o: number; h: number; l: number; c: number; v: number | null };

function weekKey(isoDate: string): string {

  const d = new Date(`${isoDate}T00:00:00Z`);

  const dow = d.getUTCDay(); // 0 = Sunday

  const start = new Date(d);

  start.setUTCDate(d.getUTCDate() - dow);

  return start.toISOString().slice(0, 10);

}

function monthKey(isoDate: string): string {

  return isoDate.slice(0, 7);

}

/** Group daily bars into weekly (Sunday start) or monthly bars. */

/** Drop bars dated on a day the market does not trade. A closed day never

 *  gets a candle, however the row reached the store. */

function realDailyRows(rows: BarRow[]): BarRow[] {

  return rows.filter((r) => isNepseTradingDay(r.tradeDate)).map((r) => {

    // Some old stored rows have impossible ranges (high below open/close,

    // or low above it, or high below low). Repair by clamping high/low to

    // include open and close. Real day kept; no row added or removed.

    const o = Number(r.open), h = Number(r.high), lo = Number(r.low), c = Number(r.close);

    if (![o, h, lo, c].every((n) => Number.isFinite(n) && n > 0)) return r;

    const nh = Math.max(h, o, c), nl = Math.min(lo, o, c);

    if (nh === h && nl === lo) return r;

    return { ...r, high: nh, low: nl };

  });

}

export function aggregateDaily(rows: BarRow[], resolution: "1D" | "1W" | "1M"): AggBar[] {

  rows = realDailyRows(rows);

  const mapped: AggBar[] = rows.map((r) => ({

    t: barTime(r.tradeDate),

    o: Number(r.open),

    h: Number(r.high),

    l: Number(r.low),

    c: Number(r.close),

    v: r.volume == null ? null : Number(r.volume),

  }));

  if (resolution === "1D") return mapped;

  const keyOf = resolution === "1W" ? weekKey : monthKey;

  const groups = new Map<string, AggBar>();

  for (let i = 0; i < rows.length; i++) {

    const key = keyOf(rows[i].tradeDate);

    const bar = mapped[i];

    const cur = groups.get(key);

    if (!cur) {

      groups.set(key, { ...bar });

    } else {

      cur.h = Math.max(cur.h, bar.h);

      cur.l = Math.min(cur.l, bar.l);

      cur.c = bar.c;

      cur.v = cur.v == null || bar.v == null ? null : cur.v + bar.v;

    }

  }

  return [...groups.values()].sort((a, b) => a.t - b.t);

}

export type HistoryPayload = {

  s: "ok" | "no_data" | "error";

  t?: number[];

  o?: number[];

  h?: number[];

  l?: number[];

  c?: number[];

  v?: number[];

  nextTime?: number;

  errmsg?: string;

  /** true when the source did not give a volume for at least one bar */

  no_volume?: boolean;

  adjust?: "adj" | "unadj";

};

const NPT_OFFSET_SEC = 5 * 3600 + 45 * 60; // UTC+5:45

/** Last graph signature persisted per symbol, so unchanged graphs are not

 *  rewritten to the DB on every chart request. */

const persistedGraphSig = new Map<string, string>();

function nptDayStartUtcSec(tsSec: number): number {

  const shifted = tsSec + NPT_OFFSET_SEC;

  return Math.floor(shifted / 86400) * 86400 - NPT_OFFSET_SEC;

}

/** NPT calendar date (YYYY-MM-DD) of an epoch-second timestamp. */

// (nptDayKey is shared from intraday-calendar.ts)

/**

 * Full intraday series — REAL minutes only, never fabricated.

 *

 *  - Every 1m/5m/15m/30m/60m candle is built solely from real 1-minute

 *    candles in intraday_candles (HF import, live sync, today's NEPSE graph).

 *  - Daily-resampled bars are NOT used: when no real minute data exists for

 *    an old period, that period simply has no candles (or `no_data`).

 *    The chart shows exactly as much data as truly exists.

 *  - Session/calendar alignment: buckets anchor to 11:00 NPT; weekend,

 *    holiday and out-of-session minutes drop out (isNepseSessionMinute).

 *

 * `want` keeps only the newest bars.

 */

async function buildFullIntraday(opts: {

  symbol: string;

  kind: string | null;

  minutes: number;

  todayBars: AggBar[];

  fromSec: number;

  toSec: number;

  countback?: number;

  dayRows?: BarRow[];

}): Promise<AggBar[]> {

  const { symbol, minutes, todayBars, fromSec, toSec, countback } = opts;

  void symbol;

  const want = countback && countback > 0 ? countback : 5000;

  const todayStart = todayBars.length ? nptDayStartUtcSec(todayBars[0].t) : 0;

  // Real accumulated minute candles from earlier days (live sync writes

  // them). Days without minute candles simply do not appear — the chart

  // is never padded with a fabricated day candle.

  let pastMinutes: Array<{ ts: number; open: number; high: number; low: number; close: number; volume: number | null }> = [];

  try {

    const raw = await getIntradayCandles(symbol.toUpperCase(), undefined, todayStart ? todayStart - 1 : undefined, 40000);

    pastMinutes = raw

      .map((r) => ({ ts: r.ts, open: r.open, high: r.high, low: r.low, close: r.close, volume: (r.volume ?? 0) > 0 ? r.volume : null }))

      .filter((r) => Number.isFinite(r.close) && r.close > 0);

  } catch {

    pastMinutes = [];

  }

  pastMinutes = pastMinutes.filter((r) => isNepseSessionMinute(r.ts));

  const pastAgg = pastMinutes.length ? aggregateIntraday(pastMinutes, minutes) : [];

  const todayAgg = todayBars

    .filter((b) => isNepseSessionMinute(b.t))

    .map((b) => ({ t: b.t, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v }));

  let bars: AggBar[] = [...pastAgg, ...todayAgg].sort((a, b) => a.t - b.t);

  // De-dup on identical timestamps. Volume is never summed: stored candles

  // and live ticks can describe the same trades, and adding them counts each

  // trade twice (the cause of the fast-growing, wrong volume). The larger

  // known volume wins; an unknown volume stays null, never a zero.

  bars = mergeSessionBars(bars, []);

  if (fromSec > 0) bars = bars.filter((b) => b.t + minutes * 60 > fromSec);

  if (toSec > 0) bars = bars.filter((b) => b.t <= toSec);

  if (bars.length > want) bars = bars.slice(-want);

  return bars;

}

function intradayPayload(bars: AggBar[]): HistoryPayload {

  if (bars.length === 0) return { s: "no_data", errmsg: "No intraday trading data for this symbol and timeframe. Switch to 1D for the daily chart." };

  // Report volume only when every bar has a known positive volume. A missing

  // volume is not zero, and the chart must not draw a zero-volume candle.

  const hasVolume = bars.length > 0 && bars.every((b) => b.v != null && b.v > 0);

  return {

    s: "ok",

    t: bars.map((b) => b.t),

    o: bars.map((b) => b.o),

    h: bars.map((b) => b.h),

    l: bars.map((b) => b.l),

    c: bars.map((b) => b.c),

    ...(hasVolume ? { v: bars.map((b) => b.v as number) } : { no_volume: true }),

  };

}

/** Daily bars straight from NEPSE, merged over the stored archive for dates

 *  NEPSE no longer serves (its history endpoint keeps roughly the last year).

 *  NEPSE wins on any date both sides have. Nothing else is ever drawn. */

async function mergedDaily(symbol: string, isIndex: boolean, countback?: number): Promise<BarRow[]> {

      const storedLimit = countback && countback > 0 ? Math.max(countback * 2, 500) : 8000;
    const [direct, stored] = await Promise.all([

    (isIndex ? getIndexDailyDirect(symbol) : getStockDailyDirect(symbol)).catch(() => [] as BarRow[]),

    getDailyBars(symbol.toUpperCase(), 0, 0, storedLimit).catch(() => [] as BarRow[]),

  ]);

  const byDate = new Map<string, BarRow>();

  const fakeFlat = (r: BarRow) =>

    r.open != null && r.high != null && r.low != null && r.close != null &&

    Number(r.open) === Number(r.high) && Number(r.high) === Number(r.low) && Number(r.low) === Number(r.close) &&

    !(r.volume != null && Number(r.volume) > 0);

  // Skip flat zero-volume bars (suspended symbols filled with last price).

  // These are never real trading candles, so they must not be drawn.

  const nowSec = Math.floor(Date.now() / 1000);

  for (const r of stored) { if (!fakeFlat(r) && canFormDailyCandle(r.tradeDate, nowSec)) byDate.set(r.tradeDate, r); }

  for (const r of direct) { if (!fakeFlat(r) && canFormDailyCandle(r.tradeDate, nowSec)) byDate.set(r.tradeDate, r); }

  for (const d of [...byDate.keys()]) if (!isNepseTradingDay(d) || !canFormDailyCandle(d, nowSec)) byDate.delete(d);

  // Fallback only: a symbol with no stored bars and nothing from NEPSE is

  // given its real recent daily rows from ShareHub (last ~30 trading days).

  // This stays out of the normal path, so it adds no lag for normal stocks.

  if (byDate.size === 0 && !isIndex) {

    const sh = await fetchShareHubRecentDaily(symbol, 3).catch(() => []);

    for (const r of sh) {

      if (isNepseTradingDay(r.tradeDate)) {

        byDate.set(r.tradeDate, { tradeDate: r.tradeDate, open: r.open, high: r.high, low: r.low, close: r.close, volume: r.volume } as BarRow);

      }

    }

  }

  return [...byDate.values()].sort((a, b) => a.tradeDate.localeCompare(b.tradeDate));

}

/** Apply stored corporate-action factors backwards (newest price unchanged).

 *  Factors come from corporate_actions.factor; bonus_pct/cash are used only

 *  when factor is missing. No factor => bars unchanged (still real prices). */

function applyCorporateFactor(rows: BarRow[], actions: Awaited<ReturnType<typeof getCorporateActions>>): BarRow[] {

  if (!actions.length || rows.length < 2) return rows;

  const out = rows.map((r) => ({ ...r }));

  let cum = 1;

  // actions oldest first; walk backwards applying cumulative factor

  const acts = [...actions].sort((a, b) => a.exDate.localeCompare(b.exDate));

  for (const a of acts) {

    let f = a.factor;

    if (!(f > 0) || Math.abs(f - 1) < 1e-9) {

      const bonus = (a.ratioPct ?? 0) / 100;

      let bf = 1 / (1 + Math.max(0, bonus));

      const cash = a.cashPerShare ?? 0;

      // cash factor needs close before ex-date; find it

      const idx = out.findIndex((r) => r.tradeDate >= a.exDate);

      if (idx > 0 && cash > 0) {

        const cb = Number(out[idx - 1].close);

        if (cb > 0 && cash <= cb * 0.1) bf *= (cb - cash) / cb;

      }

      f = bf;

    }

    if (!(f > 0) || Math.abs(f - 1) < 1e-9) continue;

    f = Math.min(1, Math.max(0.5, f));

    cum *= f;

    const idx = out.findIndex((r) => r.tradeDate >= a.exDate);

    const upto = idx >= 0 ? idx : out.length;

    for (let j = 0; j < upto; j++) {

      out[j] = { ...out[j], open: (out[j].open ?? 0) * f, high: (out[j].high ?? 0) * f, low: (out[j].low ?? 0) * f, close: (out[j].close ?? 0) * f };

    }

  }

  void cum;

  return out;

}

export async function buildHistory(

  symbolInput: string,

  resolutionRaw: string,

  fromSec: number,

  toSec: number,

  countback?: number,

  adjust: "adj" | "unadj" = "unadj",

): Promise<HistoryPayload> {

  const resolution = normalizeResolution(resolutionRaw);

  if (!resolution) {

    return {

      s: "error",

      errmsg: `Unsupported resolution: ${resolutionRaw}. Available: 1, 2, 3, 5, 10, 15, 30, 45, 60, 1D, 1W, 1M.`,

    };

  }

  const info = await findSymbol(symbolInput);

  if (!info) return { s: "error", errmsg: `Unknown symbol: ${symbolInput}` };

  if (isIntraday(resolution) && isIndexKind(info.kind)) {

    // Index intraday: today's real NEPSE tick graph grouped into candles.

    // Earlier days appear only from real accumulated minute candles.

    // Only rows that truly exist are returned; pagination is by absolute time.

    const minutes = intradayMinutes(resolution);

    const pts = await getIndexIntradayPoints(info.symbol).catch(() => [] as Array<[number, number]>);

    // Persist today's graph as real 1m candles so small timeframes still show

    // full data after market close (not a same-day cache only). Best-effort.

    if (pts.length) {

      try {

        const sig = `${pts.length}:${pts[0][0]}:${pts[pts.length - 1][0]}:${pts[pts.length - 1][1]}`;

        if (persistedGraphSig.get(info.symbol) !== sig) {

          persistedGraphSig.set(info.symbol, sig);

          const oneMin = aggregateIntraday(pts.map(([ts, price]) => ({ ts, open: price, high: price, low: price, close: price, volume: null })), 1);

          void saveIntradayCandles(info.symbol, oneMin.map((b) => ({ ts: b.t, open: b.o, high: b.h, low: b.l, close: b.c, volume: b.v })));

        }

      } catch { /* persist is best-effort */ }

    }

    const todayBars = aggregateIntraday(pts.map(([ts, price]) => ({ ts, open: price, high: price, low: price, close: price, volume: null })), minutes);

    const bars = await buildFullIntraday({ symbol: info.symbol, kind: info.kind, minutes, todayBars, fromSec, toSec, countback, dayRows: undefined });

    return intradayPayload(bars);

  }

  if (isIntraday(resolution)) {

    const minutes = intradayMinutes(resolution);

    // Today's real minute candles come from the NEPSE security graph (the

    // session being traded now) merged with the 30s live-sync candles saved

    // in the DB. Earlier days appear only from real accumulated minute

    // candles. Nothing invented, no day candles on intraday frames.

    const cap = countback ? Math.min(countback * minutes, 40000) : 40000;

    const fromTs = fromSec > 0 ? fromSec : 0;

    const [dbRaw, sgraph] = await Promise.all([

      getIntradayCandles(info.symbol, fromTs || undefined, toSec || undefined, cap).catch(() => [] as Awaited<ReturnType<typeof getIntradayCandles>>),

      getSecurityIntradayPoints(info.symbol).catch(() => [] as Array<[number, number]>),

    ]);

    const todayPts: Array<{ ts: number; open: number; high: number; low: number; close: number; volume: number | null }> = [];

    for (const r of dbRaw) todayPts.push({ ts: r.ts, open: r.open, high: r.high, low: r.low, close: r.close, volume: (r.volume ?? 0) > 0 ? r.volume : null });

    for (const [ts, price] of sgraph) {

      if (fromSec > 0 && ts < fromSec) continue;

      if (toSec > 0 && ts > toSec) continue;

      todayPts.push({ ts, open: price, high: price, low: price, close: price, volume: null });

    }

    todayPts.sort((a, b) => a.ts - b.ts);

    // Persist graph ticks as 1m candles (best-effort) so the session stays

    // available on small timeframes after the market closes.

    if (sgraph.length) {

      try {

        const sig = `${sgraph.length}:${sgraph[0][0]}:${sgraph[sgraph.length - 1][0]}:${sgraph[sgraph.length - 1][1]}`;

        if (persistedGraphSig.get(info.symbol) !== sig) {

          persistedGraphSig.set(info.symbol, sig);

          const oneMin = aggregateIntraday(sgraph.map(([ts, price]) => ({ ts, open: price, high: price, low: price, close: price, volume: null })), 1);

          void saveIntradayCandles(info.symbol, oneMin.map((b) => ({ ts: b.t, open: b.o, high: b.h, low: b.l, close: b.c, volume: b.v })));

        }

      } catch { /* persist is best-effort */ }

    }

    const todayBars = aggregateIntraday(todayPts, minutes);

    const bars = await buildFullIntraday({ symbol: info.symbol, kind: info.kind, minutes, todayBars, fromSec, toSec, countback, dayRows: undefined });

    return intradayPayload(bars);

  }

  // Index charts: real archived days + today's NEPSE tick graph, as daily bars.

  // Intraday index candles do not exist, so 1m/5m/15m/1h return no_data below.

  if (!isIntraday(resolution) && isIndexKind(info.kind)) {

    // NEPSE history endpoint only keeps ~1 year. Older real days come from

    // the archived index history; NEPSE wins on any date both sides have.

    const [directDays, archived] = await Promise.all([

      getIndexDailyDirect(info.symbol).catch(() => [] as BarRow[]),

      getIndexDailyHistory(info.symbol).catch(() => []),

    ]);

    const byDate = new Map<string, BarRow>();

    for (const d of archived) {

      if (d.o > 0 && d.c > 0) byDate.set(d.date, { tradeDate: d.date, open: d.o, high: d.h, low: d.l, close: d.c, volume: d.v });

    }

    for (const r of directDays) {

      byDate.set(r.tradeDate, {

        tradeDate: r.tradeDate,

        open: r.open ?? r.close,

        high: r.high ?? r.close,

        low: r.low ?? r.close,

        close: r.close,

        volume: r.volume,

      });

    }

    const nowSec = Math.floor(Date.now() / 1000);

    const days = [...byDate.values()].filter((d) => isNepseTradingDay(d.tradeDate) && canFormDailyCandle(d.tradeDate, nowSec)).sort((a, b) => a.tradeDate.localeCompare(b.tradeDate));

    const fromDate = fromSec > 0 ? new Date(fromSec * 1000).toISOString().slice(0, 10) : "0000-01-01";

    const toDate = new Date((toSec || Math.floor(Date.now() / 1000)) * 1000).toISOString().slice(0, 10);

    const rows: BarRow[] = days

      .filter((d) => d.tradeDate >= fromDate && d.tradeDate <= toDate);

    if (rows.length === 0) return { s: "no_data", errmsg: "No index trading data (NEPSE + archive both empty for this window)." };

    let bars = aggregateDaily(rows, resolution as "1D" | "1W" | "1M");

    if (countback && bars.length > countback) bars = bars.slice(-countback);

    return {

      s: "ok",

      t: bars.map((b) => b.t),

      o: bars.map((b) => b.o),

      h: bars.map((b) => b.h),

      l: bars.map((b) => b.l),

      c: bars.map((b) => b.c),

      ...(bars.some((b) => b.v != null && b.v > 0) ? { v: bars.map((b) => b.v ?? 0) } : { no_volume: true }),

    };

  }

  // countback counts bars of the requested resolution, so weekly and monthly

  // need enough daily rows to form that many groups.

  const factor = resolution === "1W" ? 5 : resolution === "1M" ? 23 : 1;

  const dailyCount = countback ? countback * factor : undefined;

  let rows = await mergedDaily(info.symbol, false, dailyCount);

  rows = rows.filter((r) => {

    const t = barTime(r.tradeDate);

    return (fromSec <= 0 || t + 86400 > fromSec) && (toSec <= 0 || t <= toSec);

  });

  if (dailyCount && rows.length > dailyCount) rows = rows.slice(-dailyCount);

  if (rows.length === 0) {

    const oldest = await oldestBarDate(info.symbol);

    const payload: HistoryPayload = { s: "no_data" };

    // The client asked for a window that ends before our first stored bar.

    if (oldest && toSec > 0 && toSec < barTime(oldest)) {

      payload.nextTime = barTime(oldest);

      payload.errmsg = `No bars in this window. Earliest stored bar: ${oldest}.`;

    } else if (!oldest) {

      // Stored archive empty AND NEPSE direct AND ShareHub fallback all

      // returned nothing: this symbol is delisted, suspended, merged, or

      // never traded in the sources we can reach. Say so plainly instead of

      // a generic "no data"; never fabricate a candle for it.

      payload.errmsg = info.listed

        ? `No trading data available for ${info.symbol} (delisted, suspended, merged, or no trading day in any source).`

        : `No trading data available for ${info.symbol} (not listed / delisted).`;

    } else {

      const newest = await newestBarDate(info.symbol).catch(() => null);

      payload.errmsg = newest

        ? `No bars in this window. Latest stored bar: ${newest}.`

        : "No bars for this selection yet.";

    }

    return payload;

  }

  let bars = aggregateDaily(adjust === "adj" ? applyCorporateFactor(rows, await getCorporateActions(info.symbol).catch(() => [])) : rows, resolution as "1D" | "1W" | "1M");

  if (countback && bars.length > countback) bars = bars.slice(-countback);

  const hasVolume = bars.some((b) => b.v != null && b.v > 0);

  return {

    s: "ok",

    t: bars.map((b) => b.t),

    o: bars.map((b) => b.o),

    h: bars.map((b) => b.h),

    l: bars.map((b) => b.l),

    c: bars.map((b) => b.c),

    ...(hasVolume ? { v: bars.map((b) => b.v ?? 0) } : { no_volume: true }),

    adjust,

  };

}

/** Tiny response cache for the public chart endpoints.

 *  Stale-while-revalidate: serve the last value instantly and refresh in the

 *  background, so repeat chart loads never wait on a fresh fetch. */

const cache = new Map<string, { expires: number; value: unknown; promise?: Promise<unknown> }>();

const isUsable = (v: unknown): boolean => {

  if (!v || typeof v !== "object") return true;

  const o = v as Record<string, unknown>;

  if (o.s === "error") return false;

  if (o.s === "no_data") return false;

  if (o.s === "ok" && Array.isArray(o.t) && o.t.length === 0) return false;

  return true;

};

export async function cachedJson<T>(key: string, ttlMs: number, loader: () => Promise<T>): Promise<T> {

  const now = Date.now();

  const hit = cache.get(key);

  if (hit) {

    if (hit.expires > now && isUsable(hit.value)) return hit.value as T;

    if (hit.expires > now && !isUsable(hit.value) && !hit.promise) cache.delete(key);

    if (!hit.promise) {

      hit.promise = loader()

        .then((value) => {

          if (isUsable(value)) cache.set(key, { value, expires: Date.now() + ttlMs });

          return value;

        })

        .catch(() => hit.value)

        .finally(() => {

          const cur = cache.get(key);

          if (cur) cur.promise = undefined;

        });

    }

    return hit.value as T;

  }

  const entry: { expires: number; value: unknown; promise?: Promise<unknown> } = {

    expires: 0,

    value: undefined,

    promise: loader()

      .then((value) => {

        if (isUsable(value)) cache.set(key, { value, expires: Date.now() + ttlMs });

        else if (cache.get(key) === entry) cache.delete(key);

        if (cache.size > 500) {

          const t = Date.now();

          for (const [k, v] of cache) if (v.expires <= t && !v.promise) cache.delete(k);

        }

        return value;

      })

      .catch((e) => {

        if (cache.get(key) === entry) cache.delete(key);

        throw e;

      }),

  };

  cache.set(key, entry);

  return entry.promise as Promise<T>;

}
