import "server-only";

import { getDailyBars, getMarketDailyVolume, oldestBarDate, newestBarDate, findSymbol, getCorporateActions, type BarRow } from "@/lib/charting/store";

import { getIntradayCandles } from "@/lib/db";

import { isNepseWeekday } from "@/lib/charting/calendar";

import { isIndexKind, getArchivedIndexDays } from "@/lib/charting/index-history";
import { getNepse, safeNepseCall } from "@/lib/nepse";
import { nptDayKey, canFormDailyCandle } from "@/lib/charting/intraday-calendar";

import { getStockDailyDirect, getIndexDailyDirect } from "@/lib/charting/nepse-direct";
import { nptDateOfSec, nptDayStartSec } from "@/lib/charting/daily-time";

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

/** UDF daily bar time: 00:00 UTC of the trade date.
 *  TradingView reads daily bar timestamps as UTC midnight and applies the
 *  symbol timezone (Asia/Kathmandu) only for display. Sending 00:00 NPT
 *  (18:15 UTC the day before) shifted every candle one day back, so 29 Dec
 *  appeared on 28 Dec and 23 Dec merged into 22 Dec. */
export function barTime(tradeDate: string): number {

  const utc = Date.parse(`${tradeDate}T00:00:00Z`);

  return Number.isFinite(utc) ? Math.floor(utc / 1000) : NaN;

}

export type AggBar = { t: number; o: number; h: number; l: number; c: number; v: number | null };

function weekKey(isoDate: string): string {
  // isoDate is an NPT calendar date. Group by NPT week (Sunday start).
  const d = new Date(`${isoDate}T12:00:00+05:45`);
  const dow = d.getUTCDay(); // 0 = Sunday
  const start = new Date(d);
  start.setUTCDate(d.getUTCDate() - dow);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kathmandu", year: "numeric", month: "2-digit", day: "2-digit" }).format(start);
}

function monthKey(isoDate: string): string {

  return isoDate.slice(0, 7);

}

/** Group daily bars into weekly (Sunday start) or monthly bars. */

/** Drop bars dated on a day the market does not trade. A closed day never

 *  gets a candle, however the row reached the store. */

function realDailyRows(rows: BarRow[]): BarRow[] {
  return rows.filter((r) => {
    if (!isNepseWeekday(r.tradeDate)) return false;
    const { open: o, high: h, low: l, close: c } = r;
    return o != null && h != null && l != null && c != null &&
      [o, h, l, c].every((n) => Number.isFinite(n) && n > 0) &&
      h >= Math.max(o, c) && l <= Math.min(o, c) && h >= l;
  }).sort((a, b) => a.tradeDate.localeCompare(b.tradeDate));
}

function fakeFlatBar(r: BarRow): boolean {
  if (r.open == null || r.high == null || r.low == null || r.close == null) return true;
  const o = Number(r.open), h = Number(r.high), l = Number(r.low), c = Number(r.close);
  return o === h && h === l && l === c && !(r.volume != null && Number(r.volume) > 0);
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

      const groupTime = resolution === "1W" ? barTime(key) : bar.t;
      groups.set(key, { ...bar, t: groupTime });

    } else {

      cur.h = Math.max(cur.h, bar.h);

      cur.l = Math.min(cur.l, bar.l);

      cur.c = bar.c;

      // Sum volume only from bars that actually have it. A bar without volume
      // must not nullify the whole week/month (otherwise the middle of a
      // weekly/monthly chart loses its volume). If no bar in the group has
      // volume, cur.v stays null and the chart reports no_volume.
      if (bar.v != null && Number(bar.v) > 0) {
        cur.v = (cur.v != null && Number(cur.v) > 0 ? Number(cur.v) : 0) + Number(bar.v);
      }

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

  /** Intraday only: epoch sec of the newest real minute (bucket start for >1m). */

  lastMinuteAt?: number;

  /** Intraday only: the session is still open but the series stopped early. */

  incomplete?: boolean;

  adjust?: "adj" | "unadj";

};

type Minute = { ts: number; open: number; high: number; low: number; close: number; volume: number | null };

function validMinute(r: Minute): boolean {
  return Number.isFinite(r.ts) && isNepseSessionMinute(r.ts) &&
    [r.open, r.high, r.low, r.close].every((n) => Number.isFinite(n) && n > 0) &&
    r.high >= Math.max(r.open, r.close) && r.low <= Math.min(r.open, r.close);
}

async function realIntraday(symbol: string, indexName: string | null, minutes: number, from: number, to: number, countback?: number): Promise<{ bars: AggBar[]; lastMinuteAt: number | null }> {
  // Intraday history comes only from the database: the real 1m candles saved by
  // the live accumulator (intraday_candles). Live market data is delivered
  // separately over the websocket feed, so this endpoint never calls a source.
  const stored = await getIntradayCandles(symbol.toUpperCase(), from || undefined, to || undefined, 40000).catch(() => []);
  // A session that stopped early is refetched in the background (throttled,
  // today only), so the rest of the 15m/30m/1h bars can appear.
  void import("@/lib/charting/intraday-recover")
    .then((m) => m.recoverSymbolIntradayInBackground(symbol))
    .catch(() => undefined);
  const byMinute = new Map<number, Minute>();
  // Old graph-derived rows have no traded volume. They cannot establish OHLC.
  for (const r of stored) {
    // A real price minute is kept even when its volume is unknown: dropping it
    // removed real candles (and every 15m/30m/1h bucket built from it).
    if (validMinute(r)) byMinute.set(Math.floor(r.ts / 60) * 60, r);
  }
  const unknownVolume = new Set([...byMinute.values()].filter((r) => r.volume == null).map((r) => sessionBucketStart(r.ts, minutes)));
  let bars = aggregateRealIntraday([...byMinute.values()], minutes).map((b) =>
    unknownVolume.has(b.t) ? { ...b, v: null } : b);
  if (from > 0) bars = bars.filter((b) => b.t + minutes * 60 > from);
  if (to > 0) bars = bars.filter((b) => b.t <= to);
  const minutes_ = [...byMinute.values()].map((r) => Math.floor(r.ts / 60) * 60);
  const lastMinuteAt = minutes_.length ? Math.max(...minutes_) : null;
  return { bars: countback && countback > 0 ? bars.slice(-countback) : bars, lastMinuteAt };
}

const SHAREHUB_INDEX_NAMES: Record<string, string> = {
  "NEPSE INDEX": "NEPSE", "BANKING SUBINDEX": "BANKING",
  "DEVELOPMENT BANK INDEX": "DEVBANK", "HYDROPOWER INDEX": "HYDROPOWER",
  "FINANCE INDEX": "FINANCE", "HOTELS AND TOURISM INDEX": "HOTELS",
  "LIFE INSURANCE": "LIFEINSU", "MANUFACTURING AND PROCESSING": "MANUFACTURE",
  "MICROFINANCE INDEX": "MICROFINANCE", "NON LIFE INSURANCE": "NONLIFEINSU",
  "OTHERS INDEX": "OTHERS", "TRADING INDEX": "TRADING",
};

function intradayPayload(bars: AggBar[], lastMinuteAt: number | null = null): HistoryPayload {

  if (bars.length === 0) return { s: "no_data", errmsg: "No intraday trading data for this symbol and timeframe. Switch to 1D for the daily chart." };

  // An intraday series that stops before the session ends must say so. Without
  // this flag the chart shows a stale last price (e.g. 2558.28 at 12:24) as if
  // it were the current value, while the daily bar carries a different close.
  const nowSec = Math.floor(Date.now() / 1000);
  const incomplete = lastMinuteAt != null && isNepseSessionMinute(nowSec) && lastMinuteAt < nowSec - 180;

  // Always report the volume array (0 where the source has none) so the
  // histogram stays active on every chunk the chart loads. A chunk that
  // happens to contain no volume bars must not drop the whole series —
  // otherwise the middle of the chart loses its volume bars.

  const hasVolume = true;

  return {

    s: "ok",

    t: bars.map((b) => b.t),

    o: bars.map((b) => b.o),

    h: bars.map((b) => b.h),

    l: bars.map((b) => b.l),

    c: bars.map((b) => b.c),

    v: bars.map((b) => (b.v != null && Number(b.v) > 0 ? Number(b.v) : 0)),

    ...(lastMinuteAt != null ? { lastMinuteAt } : {}),

    ...(incomplete ? { incomplete: true } : {}),

  };

}

/** Daily bars straight from NEPSE, merged over the stored archive for dates

 *  NEPSE no longer serves (its history endpoint keeps roughly the last year).

 *  NEPSE wins on any date both sides have. Nothing else is ever drawn. */

async function mergedDaily(symbol: string, isIndex: boolean, fromSec: number = 0, toSec: number = 0, countback?: number): Promise<BarRow[]> {
  // All daily history comes from the chart database only. No source is called,
  // so a chart load never waits on a network round trip to NEPSE/ShareHub.
  const stored = countback && countback > 0
    ? await getDailyBars(symbol.toUpperCase(), 0, toSec, Math.max(countback + 50, 300)).catch(() => [] as BarRow[])
    : fromSec > 0
      ? await getDailyBars(symbol.toUpperCase(), fromSec, toSec, undefined).catch(() => [] as BarRow[])
      : await getDailyBars(symbol.toUpperCase(), 0, 0, 0).catch(() => [] as BarRow[]);

  const byDate = new Map<string, BarRow>();

  const fakeFlat = (r: BarRow) =>

    r.open != null && r.high != null && r.low != null && r.close != null &&

    Number(r.open) === Number(r.high) && Number(r.high) === Number(r.low) && Number(r.low) === Number(r.close) &&

    !(r.volume != null && Number(r.volume) > 0);

  // Skip flat zero-volume bars (suspended symbols filled with last price).

  // These are never real trading candles, so they must not be drawn.

  const nowSec = Math.floor(Date.now() / 1000);

  for (const r of realDailyRows(stored)) { if (!fakeFlat(r) && canFormDailyCandle(r.tradeDate, nowSec)) byDate.set(r.tradeDate, r); }

  for (const d of [...byDate.keys()]) if (!isNepseWeekday(d) || !canFormDailyCandle(d, nowSec)) byDate.delete(d);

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

  // Adjust date range for weekly/monthly aggregation so the first/last
  // weekly/monthly bar includes all its constituent daily bars, even when
  // the requested window starts mid-week or mid-month (e.g. after a holiday).
  if (resolution === "1W" || resolution === "1M") {
    if (fromSec > 0) {
      const fd = nptDateOfSec(fromSec);
      if (resolution === "1W") {
        fromSec = nptDayStartSec(weekKey(fd));
      } else {
        fromSec = nptDayStartSec(fd.slice(0, 7) + "-01");
      }
    }
    if (toSec > 0) {
      const td = nptDateOfSec(toSec);
      if (resolution === "1W") {
        const sun = weekKey(td);
        const d = new Date(sun + "T12:00:00+05:45");
        d.setUTCDate(d.getUTCDate() + 6);
        const sat = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kathmandu", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
        toSec = nptDayStartSec(sat) + 86400;
      } else {
        const [y, m] = td.split("-").map(Number);
        const lastDay = new Date(y, m, 0).getDate();
        const lastDate = `${y}-${String(m).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
        toSec = nptDayStartSec(lastDate) + 86400;
      }
    }
  }

  if (isIntraday(resolution)) {
    const indexName = isIndexKind(info.kind)
      ? (SHAREHUB_INDEX_NAMES[info.symbol.toUpperCase()] ?? info.symbol.replace(/ INDEX$| SUBINDEX$/, ""))
      : null;
    const intra = await realIntraday(info.symbol, indexName, intradayMinutes(resolution), fromSec, toSec, countback);
    return intradayPayload(intra.bars, intra.lastMinuteAt);
  }

  // Index charts: real archived days + today's NEPSE tick graph, as daily bars.

  // Intraday index candles do not exist, so 1m/5m/15m/1h return no_data below.

  if (!isIntraday(resolution) && isIndexKind(info.kind)) {

    // NEPSE history endpoint only keeps ~1 year. Older real days come from

    // the archived index history; NEPSE wins on any date both sides have.

    // A small first screen must not read the whole archive. Range requests
    // still read the requested window through the full limit.
    const small = countback != null && countback <= 200;
    const storedLimit = small ? Math.max(countback + 50, 300) : 10000;
    const archiveLimit = small ? Math.max(countback + 200, 400) : 10000;
    const useCountback = countback != null && countback > 0;

    // Index history comes from the chart database and the archived index days
    // only. No source is called; the live feed updates today's bar separately.
    const [archived, storedDays] = await Promise.all([

      getArchivedIndexDays(info.name ?? info.symbol, archiveLimit).catch(() => []),

      getDailyBars(info.symbol, 0, useCountback ? toSec : 0, storedLimit).catch(() => [] as BarRow[]),

    ]);

    const byDate = new Map<string, BarRow>();

    for (const d of archived) {

      if (d.o > 0 && d.c > 0) byDate.set(d.date, { tradeDate: d.date, open: d.o, high: d.h, low: d.l, close: d.c, volume: d.v });

    }

    // Stored daily bars fill gaps the archive does not have; the archive wins
    // on any date both sides cover. A stored row must still have valid OHLC
    // (open/high/low/close all positive and internally consistent) — otherwise
    // a corrupted source row (e.g. ShareHub close copied from high) would be
    // drawn as a real candle on a day the archive does not cover.
    for (const r of storedDays) {
      const o = Number(r.open), h = Number(r.high), l = Number(r.low), c = Number(r.close);
      // Index bars may legitimately be flat (open=high=low=close) with no
      // volume on older history where only the close was recorded. Keep them;
      // only the stock path skips flat zero-volume bars (suspended symbols).
      const validStored =
        r.close != null && Number.isFinite(c) && c > 0 &&
        Number.isFinite(o) && o > 0 && Number.isFinite(h) && h > 0 && Number.isFinite(l) && l > 0 &&
        h >= Math.max(o, c) && l <= Math.min(o, c) && h >= l;
      if (!validStored) continue;
      const existing = byDate.get(r.tradeDate);
      // The chart database is the official, idempotently backfilled source.
      // Archive rows can be partial or stale because they were collected
      // before session close. A complete stored OHLCV bar wins over the archive
      // for that date; no values are invented or interpolated.
      if (!existing) {
        byDate.set(r.tradeDate, r);
        continue;
      }
      byDate.set(r.tradeDate, r);
    }



    const nowSec = Math.floor(Date.now() / 1000);

    const days = [...byDate.values()].filter((d) => isNepseWeekday(d.tradeDate) && canFormDailyCandle(d.tradeDate, nowSec)).sort((a, b) => a.tradeDate.localeCompare(b.tradeDate));


    const fromDate = fromSec > 0 ? nptDateOfSec(fromSec) : "0000-01-01";
    const toDate = nptDateOfSec(toSec || Math.floor(Date.now() / 1000));

    let rows: BarRow[] = days

      .filter((d) => (useCountback ? true : d.tradeDate >= fromDate) && d.tradeDate <= toDate);

    if (rows.length === 0) return { s: "no_data", errmsg: "No index trading data (NEPSE + archive both empty for this window)." };

    // Volume bar shows real traded SHARES, not turnover. The NEPSE index's
    // stored volume is the market turnover value; the share total is the sum
    // of every stock's volume for that date (getMarketDailyVolume).
    if (info.symbol.toUpperCase() === "NEPSE INDEX" && rows.length) {
      const mv = await getMarketDailyVolume(rows[0].tradeDate, rows[rows.length - 1].tradeDate).catch(() => new Map<string, number>());
      if (mv.size) {
        rows = rows.map((r) => {
          const sv = mv.get(r.tradeDate);
          return sv != null && sv > 0 ? { ...r, volume: sv } : r;
        });
      }
    }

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

      ...{ v: bars.map((b) => (b.v != null && Number(b.v) > 0 ? Number(b.v) : 0)) },

    };

  }

  // countback counts bars of the requested resolution, so weekly and monthly

  // need enough daily rows to form that many groups.

  const factor = resolution === "1W" ? 5 : resolution === "1M" ? 23 : 1;

  const dailyCount = countback ? countback * factor : undefined;

  // Fetch the daily rows and corporate actions in parallel: one network
  // round trip instead of two.
  const [rowsRaw, actions] = await Promise.all([
    mergedDaily(info.symbol, false, fromSec, toSec, dailyCount),
    adjust === "adj" ? getCorporateActions(info.symbol).catch(() => []) : Promise.resolve([]),
  ]);
  let rows = rowsRaw;

  rows = rows.filter((r) => {

    const t = barTime(r.tradeDate);

    const afterFrom = countback && countback > 0 ? true : fromSec <= 0 || t + 86400 > fromSec;

    return afterFrom && (toSec <= 0 || t <= toSec);

  });

  // Only trim to the requested bar count for a full-history (fromSec=0)
  // request. A scrolled range request must keep every bar in its window,
  // otherwise older chunks lose their leading bars.
  if (fromSec <= 0 && dailyCount && rows.length > dailyCount) rows = rows.slice(-dailyCount);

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

      // The chart asked for a window after the last stored bar (a symbol that
      // stopped trading). Tell it where the data is, so it can move there
      // instead of showing an empty screen.

      if (newest && fromSec > 0 && fromSec > barTime(newest) + 86_400) {

        payload.nextTime = barTime(newest);

      }

    }

    return payload;

  }

  let bars = aggregateDaily(adjust === "adj" ? applyCorporateFactor(rows, actions) : rows, resolution as "1D" | "1W" | "1M");

  if (countback && bars.length > countback) bars = bars.slice(-countback);

  if (!bars.length) return { s: "no_data", errmsg: "No valid candles for this window." };
  const hasVolume = true;

  return {

    s: "ok",

    t: bars.map((b) => b.t),

    o: bars.map((b) => b.o),

    h: bars.map((b) => b.h),

    l: bars.map((b) => b.l),

    c: bars.map((b) => b.c),

    v: bars.map((b) => (b.v != null && Number(b.v) > 0 ? Number(b.v) : 0)),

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
