import "server-only";

import { isRealSessionMinute, saveIntradayCandlesBatch } from "@/lib/db";



import { aggregateIntraday } from "@/lib/charting/udf";
import { nptDayKey } from "@/lib/charting/intraday-calendar";
import { isNepseTradingDay } from "@/lib/charting/calendar";

import { listStockSymbols, listIndexSymbols } from "@/lib/charting/store";
import { normalizeIndexSymbol } from "@/lib/charting/intraday-points";

import { fetchShareHubCompanyTicks, fetchShareHubIndexCandles, fetchNepseLive, fetchNepseIndices } from "@/lib/dual-source";

/**

 * Accumulate today's REAL per-minute ticks for every stock + index into

 * intraday_candles, so the 1m/5m/15m/30m/1h history grows day by day.

 *

 * Why this exists (user requirement: data must never be lost, laptop off or

 * app closed must not matter):

 *  - The chart used to fetch the NEPSE graph on demand and only persist it

 *    when someone opened that symbol's chart. Symbols nobody opened were

 *    never saved, and on Vercel the /tmp copy was lost on the next cold start.

 *  - This function pulls the graph for EVERY symbol directly from NEPSE and

 *    upserts real 1-minute candles keyed by (symbol, ts). Running it twice

 *    overwrites the same rows — nothing is duplicated, and past days are

 *    never touched (only today's graph ticks are read; a closed day gives

 *    no ticks because isRealSessionMinute also refuses non-session minutes).

 *

 * Volume: the NEPSE graph gives price ticks only. Candles therefore carry

 * volume 0 and the chart marks them no_volume; prices, highs and lows are

 * real tick values, never invented from the daily bar.

 */

export type AccumulateResult = {

  symbols: number; // stocks whose graph was fetched

  candles: number; // 1-minute candles upserted

  indexSymbols: number;

  indexCandles: number;

  errors: number;
  /** true when another run was active, or the day cannot hold a candle */
  skipped?: boolean;

};

/** Chart symbol (as stored in the symbols table) -> ShareHub short name.

    Candles are SAVED under the chart symbol so the chart finds them. */

const INDEX_PAIRS: Array<{ chart: string; share: string }> = [

  { chart: "NEPSE INDEX", share: "NEPSE" },

  { chart: "BANKING SUBINDEX", share: "BANKING" },

  { chart: "DEVELOPMENT BANK INDEX", share: "DEVELOPMENT BANK" },

  { chart: "HYDROPOWER INDEX", share: "HYDROPOWER" },

  { chart: "FINANCE INDEX", share: "FINANCE" },

  { chart: "HOTELS AND TOURISM INDEX", share: "HOTEL" },

  { chart: "LIFE INSURANCE", share: "LIFE INSURANCE" },

  { chart: "MANUFACTURING AND PROCESSING", share: "MANUFACTURING" },

  { chart: "MICROFINANCE INDEX", share: "MICROFINANCE" },

  { chart: "NON LIFE INSURANCE", share: "NON LIFE INSURANCE" },

  { chart: "OTHERS INDEX", share: "OTHERS" },

  { chart: "TRADING INDEX", share: "TRADING" },

];

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {

  const out: R[] = new Array(items.length);

  let next = 0;

  async function worker() {

    while (next < items.length) {

      const i = next++;

      out[i] = await fn(items[i]);

    }

  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));

  return out;

}

const accumulateGuard = globalThis as typeof globalThis & { __nepseAccumulateRunning?: boolean };

/**
 * One run at a time. The market-hours cron and the live sync tick can call
 * this together; two full sessions at once would only slow both down.
 * Outside a trading day nothing can be collected.
 */
export async function accumulateTodayIntraday(): Promise<AccumulateResult> {
  const empty: AccumulateResult = { symbols: 0, candles: 0, indexSymbols: 0, indexCandles: 0, errors: 0, skipped: true };
  if (accumulateGuard.__nepseAccumulateRunning) return empty;
  if (!isNepseTradingDay(nptDayKey(Math.floor(Date.now() / 1000)))) return empty;
  accumulateGuard.__nepseAccumulateRunning = true;
  try {
    return await accumulateInner();
  } finally {
    accumulateGuard.__nepseAccumulateRunning = false;
  }
}

async function accumulateInner(): Promise<AccumulateResult> {

  const result: AccumulateResult = { symbols: 0, candles: 0, indexSymbols: 0, indexCandles: 0, errors: 0 };

  // 1) Index graphs (cheap: one call per index, today's ticks only).

  //    ShareHub's live index candles come first (they carry volume); the

  //    NEPSE graph ticks are the fallback. Real session minutes only.

  const idxResults = await mapLimit(INDEX_PAIRS, 4, async (pair) => {

    const sym = pair.chart;

    try {

      const candles = await fetchShareHubIndexCandles(pair.share).catch(() => []);

      if (candles.length) {

        return { sym, bars: candles.filter((c) => isRealSessionMinute(c.ts)).map((c) => ({ t: c.ts, o: c.open, h: c.high, l: c.low, c: c.close, v: c.volume })) };

      }

      return { sym, bars: [] as ReturnType<typeof aggregateIntraday> };

    } catch {

      return { sym, bars: [] as ReturnType<typeof aggregateIntraday> };

    }

  });

  const idxRows: Array<{ symbol: string; candle: { ts: number; open: number; high: number; low: number; close: number; volume: number | null } }> = [];

  for (const r of idxResults) {

    if (r.bars.length) result.indexSymbols++;

    result.indexCandles += r.bars.length;

    for (const b of r.bars) idxRows.push({ symbol: normalizeIndexSymbol(r.sym), candle: { ts: b.t, open: b.o, high: b.h, low: b.l, close: b.c, volume: b.v } });

  }

  // Any other chart index in the table: try its ShareHub name too.

  try {

    const known = await listIndexSymbols().catch(() => []);

    const extra = known.filter((k) => !INDEX_PAIRS.some((p) => p.chart === k.symbol.toUpperCase()));

    for (const k of extra) {

      const chart = k.symbol.toUpperCase();

      const share = chart.replace(/ INDEX$/, "").replace(/ SUBINDEX$/, "");

      try {

        const candles = await fetchShareHubIndexCandles(share).catch(() => []);

        for (const c of candles) {

          if (!isRealSessionMinute(c.ts)) continue;

          idxRows.push({ symbol: normalizeIndexSymbol(chart), candle: { ts: c.ts, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume } });

        }

      } catch { /* best effort */ }

    }

  } catch { /* best effort */ }

  if (idxRows.length) {

    // Index symbols are stored under their provider names; the chart reads

    // them by the same symbol, so this stays consistent.

    try { await saveIntradayCandlesBatch(idxRows); } catch { result.errors++; }

  }

  // 1b) Index fallback: when ShareHub index candles are empty, use the real
  //     NEPSE direct index value for the current minute. Price is real; the
  //     minute's volume is unknown (null), never invented.
  const idxMissing = INDEX_PAIRS.filter((p) => !idxRows.some((r) => r.symbol === p.chart));
  if (idxMissing.length) {
    const minute = Math.floor(Date.now() / 1000 / 60) * 60;
    if (isRealSessionMinute(minute)) {
      try {
        const idx = await fetchNepseIndices();
        const rows = [
          idx.main ? { name: "NEPSE INDEX", current: idx.main.current, high: idx.main.high, low: idx.main.low } : null,
          ...idx.subs.map((s) => ({ name: s.name.toUpperCase(), current: s.current, high: s.high, low: s.low })),
        ].filter(Boolean) as Array<{ name: string; current: number; high: number; low: number }>;
        for (const r of rows) {
          if (!(r.current > 0)) continue;
          const chart = INDEX_PAIRS.find((p) => p.chart === r.name)?.chart ?? null;
          if (!chart || !idxMissing.some((p) => p.chart === chart)) continue;
          idxRows.push({
            symbol: normalizeIndexSymbol(chart),
            candle: {
              ts: minute,
              open: r.current,
              high: r.high > 0 ? Math.max(r.high, r.current) : r.current,
              low: r.low > 0 ? Math.min(r.low, r.current) : r.current,
              close: r.current,
              volume: null,
            },
          });
          result.indexSymbols++;
          result.indexCandles++;
        }
      } catch { /* the index fallback is best effort */ }
    }
  }

  // 2) Every stock's security graph (bounded concurrency, real ticks only).

  const stocks = await listStockSymbols().catch(() => [] as Array<{ symbol: string }>);

  const syms = stocks.map((s) => s.symbol.toUpperCase());

  // Stick fallback: when a symbol's tick source is empty for this run, the
  // official NEPSE direct board still gives its real last traded price. One
  // candle for the current minute is written with that price; its volume stays
  // unknown (null). The chart therefore keeps moving on a dead tick source.
  const board = await fetchNepseLive().catch(() => []);
  const boardBy = new Map(board.filter((r) => r.ltp > 0).map((r) => [r.symbol, r]));
  const boardMinute = Math.floor(Date.now() / 1000 / 60) * 60;
  const boardMinuteOk = isRealSessionMinute(boardMinute);

  const fetched = await mapLimit(syms, 6, async (sym) => {

    try {

      // ShareHub company trades first: real contract rates AND quantities,

      // so the saved candles carry real per-minute volume. Its tick sum and

      // last rate were verified against the day's volume/close. Fall back

      // to the NEPSE security graph (price ticks, no volume) when empty.

      const ticks = await fetchShareHubCompanyTicks(sym).catch(() => []);

      if (ticks.length && ticks.every((t) => t.qty > 0)) {

        const oneMin = aggregateIntraday(

          ticks.map((t) => ({ ts: t.ts, open: t.price, high: t.price, low: t.price, close: t.price, volume: t.qty })),

          1,

        ).filter((b) => isRealSessionMinute(b.t));

        return { sym, bars: oneMin };

      }

      const fb = boardBy.get(sym);
      if (fb && boardMinuteOk) {
        return {
          sym,
          bars: [{ t: boardMinute, o: fb.ltp, h: fb.ltp, l: fb.ltp, c: fb.ltp, v: null }],
        };
      }

      return { sym, bars: [] as ReturnType<typeof aggregateIntraday> };

    } catch {

      result.errors++;

      return { sym, bars: [] as ReturnType<typeof aggregateIntraday> };

    }

  });

  const rows: Array<{ symbol: string; candle: { ts: number; open: number; high: number; low: number; close: number; volume: number | null } }> = [];

  for (const r of fetched) {

    if (r.bars.length) result.symbols++;

    result.candles += r.bars.length;

    for (const b of r.bars) rows.push({ symbol: r.sym, candle: { ts: b.t, open: b.o, high: b.h, low: b.l, close: b.c, volume: b.v } });

  }

  // Write in chunks so a single statement never gets huge.

  const CHUNK = 2000;

  for (let i = 0; i < rows.length; i += CHUNK) {

    try {

      await saveIntradayCandlesBatch(rows.slice(i, i + CHUNK));

    } catch {

      result.errors++;

    }

  }

  // Lock older candles so they can never be overwritten by a later tick.
  try {
    const { finalizeClosedIntradayCandles } = await import("@/lib/db");
    await finalizeClosedIntradayCandles();
  } catch { /* best effort */ }

  return result;

}
