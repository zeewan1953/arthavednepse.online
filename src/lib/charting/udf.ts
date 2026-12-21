import "server-only";

import { getDailyBars, oldestBarDate, newestBarDate, findSymbol, getCorporateActions, type BarRow } from "@/lib/charting/store";

import { getIntradayCandles } from "@/lib/db";

import { isNepseTradingDay } from "@/lib/charting/calendar";

import { isIndexKind, getArchivedIndexDays } from "@/lib/charting/index-history";
import { getNepse, safeNepseCall } from "@/lib/nepse";
import { nptDayKey, canFormDailyCandle } from "@/lib/charting/intraday-calendar";

import { getStockDailyDirect, getIndexDailyDirect } from "@/lib/charting/nepse-direct";

import { fetchShareHubRecentDaily, fetchShareHubIndexCandles, fetchShareHubCompanyTicks } from "@/lib/dual-source";

import { aggregateRealIntraday, isNepseSessionMinute, sessionBucketStart } from "@/lib/charting/intraday-calendar";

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
  return rows.filter((r) => {
    if (!isNepseTradingDay(r.tradeDate)) return false;
    const { open: o, high: h, low: l, close: c } = r;
    return o != null && h != null && l != null && c != null &&
      [o, h, l, c].every((n) => Number.isFinite(n) && n > 0) &&
      h >= Math.max(o, c) && l <= Math.min(o, c) && h >= l;
  }).sort((a, b) => a.tradeDate.localeCompare(b.tradeDate));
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

type Minute = { ts: number; open: number; high: number; low: number; close: number; volume: number | null };

function validMinute(r: Minute): boolean {
  return Number.isFinite(r.ts) && isNepseSessionMinute(r.ts) &&
    [r.open, r.high, r.low, r.close].every((n) => Number.isFinite(n) && n > 0) &&
    r.high >= Math.max(r.open, r.close) && r.low <= Math.min(r.open, r.close);
}

async function realIntraday(symbol: string, indexName: string | null, minutes: number, from: number, to: number, countback?: number): Promise<AggBar[]> {
  const [stored, source] = await Promise.all([
    getIntradayCandles(symbol.toUpperCase(), from || undefined, to || undefined, 40000).catch(() => []),
    indexName ? fetchShareHubIndexCandles(indexName).catch(() => []) : fetchShareHubCompanyTicks(symbol).catch(() => []),
  ]);
  const byMinute = new Map<number, Minute>();
  // Old graph-derived rows have no traded volume. They cannot establish OHLC.
  for (const r of stored) {
    if (r.volume != null && r.volume > 0 && validMinute(r)) byMinute.set(Math.floor(r.ts / 60) * 60, r);
  }
  if (indexName) {
    for (const r of source) {
      if ("open" in r && validMinute(r)) byMinute.set(Math.floor(r.ts / 60) * 60, { ...r, volume: r.volume > 0 ? r.volume : null });
    }
  } else {
    const ticks: Minute[] = [];
    for (const r of source) {
      if (!("price" in r) || !Number.isFinite(r.price) || r.price <= 0 || r.qty <= 0 || !isNepseSessionMinute(r.ts)) continue;
      ticks.push({ ts: r.ts, open: r.price, high: r.price, low: r.price, close: r.price, volume: r.qty });
    }
    for (const b of aggregateRealIntraday(ticks, 1)) {
      byMinute.set(b.t, { ts: b.t, open: b.o, high: b.h, low: b.l, close: b.c, volume: b.v });
    }
  }
  const unknownVolume = new Set([...byMinute.values()].filter((r) => r.volume == null).map((r) => sessionBucketStart(r.ts, minutes)));
  let bars = aggregateRealIntraday([...byMinute.values()], minutes).map((b) =>
    unknownVolume.has(b.t) ? { ...b, v: null } : b);
  if (from > 0) bars = bars.filter((b) => b.t + minutes * 60 > from);
  if (to > 0) bars = bars.filter((b) => b.t <= to);
  return countback && countback > 0 ? bars.slice(-countback) : bars;
}

const SHAREHUB_INDEX_NAMES: Record<string, string> = {
  "NEPSE INDEX": "NEPSE", "BANKING SUBINDEX": "BANKING",
  "DEVELOPMENT BANK INDEX": "DEVELOPMENT BANK", "HYDROPOWER INDEX": "HYDROPOWER",
  "FINANCE INDEX": "FINANCE", "HOTELS AND TOURISM INDEX": "HOTEL",
  "LIFE INSURANCE": "LIFE INSURANCE", "MANUFACTURING AND PROCESSING": "MANUFACTURING",
  "MICROFINANCE INDEX": "MICROFINANCE", "NON LIFE INSURANCE": "NON LIFE INSURANCE",
  "OTHERS INDEX": "OTHERS", "TRADING INDEX": "TRADING",
};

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

  for (const r of realDailyRows(stored)) { if (!fakeFlat(r) && canFormDailyCandle(r.tradeDate, nowSec)) byDate.set(r.tradeDate, r); }

  for (const r of realDailyRows(direct)) { if (!fakeFlat(r) && canFormDailyCandle(r.tradeDate, nowSec)) byDate.set(r.tradeDate, r); }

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

    if (!Number.isFinite(f)) continue;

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

  if (isIntraday(resolution)) {
    const indexName = isIndexKind(info.kind)
      ? (SHAREHUB_INDEX_NAMES[info.symbol.toUpperCase()] ?? info.symbol.replace(/ INDEX$| SUBINDEX$/, ""))
      : null;
    return intradayPayload(await realIntraday(info.symbol, indexName, intradayMinutes(resolution), fromSec, toSec, countback));
  }

  // Index charts: real archived days + today's NEPSE tick graph, as daily bars.

  // Intraday index candles do not exist, so 1m/5m/15m/1h return no_data below.

  if (!isIntraday(resolution) && isIndexKind(info.kind)) {

    // NEPSE history endpoint only keeps ~1 year. Older real days come from

    // the archived index history; NEPSE wins on any date both sides have.

    const storedLimit = countback && countback > 0 ? Math.max(countback * 2, 500) : 8000;

    const [directDays, archived, storedDays] = await Promise.all([

      getIndexDailyDirect(info.symbol).catch(() => [] as BarRow[]),

      getArchivedIndexDays(info.name ?? info.symbol).catch(() => []),

      getDailyBars(info.symbol, 0, 0, storedLimit).catch(() => [] as BarRow[]),

    ]);

    const byDate = new Map<string, BarRow>();

    for (const d of archived) {

      if (d.o > 0 && d.c > 0) byDate.set(d.date, { tradeDate: d.date, open: d.o, high: d.h, low: d.l, close: d.c, volume: d.v });

    }

    // The stored archive has decades of index days. It fills what the live

    // endpoint and the small archive file no longer serve.

    for (const r of storedDays) {

      if (r.close != null && Number(r.close) > 0) byDate.set(r.tradeDate, r);

    }

    for (const r of directDays) {

      byDate.set(r.tradeDate, {

        tradeDate: r.tradeDate,

        open: r.open,

        high: r.high,

        low: r.low,

        close: r.close,

        volume: r.volume,

      });

    }

    const nowSec = Math.floor(Date.now() / 1000);

    const days = [...byDate.values()].filter((d) => isNepseTradingDay(d.tradeDate) && canFormDailyCandle(d.tradeDate, nowSec)).sort((a, b) => a.tradeDate.localeCompare(b.tradeDate));

    // Append a live today candle from the NEPSE index API so the chart
    // reflects the current session even before NEPSE publishes today's OHLC.
    const todayKey = nptDayKey(Math.floor(Date.now() / 1000));
    if (isNepseTradingDay(todayKey) && canFormDailyCandle(todayKey, Math.floor(Date.now() / 1000)) && !days.some((d) => d.tradeDate === todayKey)) {
      try {
        const idx = await safeNepseCall(() => getNepse().getNepseIndex(), "NEPSE Index");
        const ni: any = Array.isArray(idx) ? (idx as any[]).find((i) => i?.index === "NEPSE Index") : idx;
        if (ni) {
          const high = Number(ni.high ?? ni.highIndex);
          const low = Number(ni.low ?? ni.lowIndex);
          const close = Number(ni.currentValue ?? ni.close ?? ni.closingIndex);
          const open = Number(ni.previousClose ?? ni.open ?? ni.openIndex ?? close);
          if (Number.isFinite(high) && Number.isFinite(low) && Number.isFinite(close) && high > 0 && low > 0 && close > 0) {
            days.push({ tradeDate: todayKey, open: open > 0 ? open : close, high, low, close, volume: null } as BarRow);
            days.sort((a, b) => a.tradeDate.localeCompare(b.tradeDate));
          }
        }
      } catch { /* ignore */ }
    }

    const fromDate = fromSec > 0 ? new Date(fromSec * 1000).toISOString().slice(0, 10) : "0000-01-01";

    const toDate = new Date((toSec || Math.floor(Date.now() / 1000)) * 1000).toISOString().slice(0, 10);

    const rows: BarRow[] = days

      .filter((d) => d.tradeDate >= fromDate && d.tradeDate <= toDate);

    if (rows.length === 0) return { s: "no_data", errmsg: "No index trading data (NEPSE + archive both empty for this window)." };

    let bars = aggregateDaily(rows, resolution as "1D" | "1W" | "1M");

    if (countback && bars.length > countback) bars = bars.slice(-countback);
    if (!bars.length) return { s: "no_data", errmsg: "No valid index candles for this window." };

    return {

      s: "ok",

      t: bars.map((b) => b.t),

      o: bars.map((b) => b.o),

      h: bars.map((b) => b.h),

      l: bars.map((b) => b.l),

      c: bars.map((b) => b.c),

      ...(bars.length > 0 && bars.every((b) => b.v != null && b.v > 0) ? { v: bars.map((b) => b.v ?? 0) } : { no_volume: true }),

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

  if (!bars.length) return { s: "no_data", errmsg: "No valid candles for this window." };
  const hasVolume = bars.length > 0 && bars.every((b) => b.v != null && b.v > 0);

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
