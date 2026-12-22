"use server";

/**

 * Price Relative Strength (PRS) — stock vs NEPSE index, computed from our

 * own stored daily bars (chart DB ohlcv_daily). No paid API, no copied

 * data: every number below is calculated here from verified bars.

 *

 * Columns (mirrors the ShareHub relative-strength layout):

 *  - Rank / RS Score: percentile rank (0-100) of the stock's average

 *    trend = mean(beat3M, beat6M), where each

 *    return is the stock return MINUS the NEPSE index return over the

 *    same window ("Beat NEPSE"). Only stocks with enough bars for the

 *    window are ranked in it; a missing window stays null ("—"), never

 *    filled with another window's number.

 *  - RS Rating: badge from the score. >=90 Leader, >=75 Strong,

 *    >=50 Neutral, >=25 Weak, else Lagging.

 *  - 5d Δ: 5-session change of the RS score; null until 5 sessions of

 *    history exist (needs older bars).

 *  - Category: from the 3M beat value. >=20% Strong Outperformer,

 *    >=5% Outperformer, >-5% In Line, >=-20% Underperformer, else

 *    Weak.

 *  - Close / Day %: latest stored bar close and its day change.

 *  - 3M/6M/9M/12M: stock return minus NEPSE return (%) over ~63/126/

 *    189/252 trading sessions ending at the latest bar.

 *

 * Windows use trading sessions (bars), not calendar days, so holidays

 * and weekends never skew the result. Partial windows are excluded

 * from that window's score (a stock listed 4 months ago gets 3M only).

 */

import { queryRows, listStockSymbols } from "@/lib/charting/store";
import { BENCHMARK_ALIASES } from "@/lib/gateway/benchmark";

export type RelativeStrengthRow = {

  symbol: string;

  company_name: string;

  sector: string | null;

  close: number | null;

  dayPct: number | null;

  high52: number | null;

  low52: number | null;

  rank: number;

  rsScore: number;

  rsRating: string;

  rsDelta5d: number | null;

  category: string;

  beat3m: number | null;

  beat6m: number | null;

  beat9m: number | null;

  beat12m: number | null;

  ret3m: number | null;

  ret6m: number | null;

  ret9m: null | number;

  ret12m: number | null;

  tradeDate: string;

};

const WINDOWS = [

  { key: "3m", sessions: 63 },

  { key: "6m", sessions: 126 },

  { key: "9m", sessions: 189 },

  { key: "12m", sessions: 252 },

] as const;

type Bar = { tradeDate: string; close: number };

function ret(series: Bar[], sessions: number): number | null {

  if (series.length < sessions + 1) return null;

  const last = series[series.length - 1].close;

  const base = series[series.length - 1 - sessions].close;

  if (!(base > 0) || !(last > 0)) return null;

  return ((last - base) / base) * 100;

}

/** Percentile rank 0-100 of each value inside its own array (ties share). */

function percentileScores(values: number[]): number[] {

  const sorted = [...values].sort((a, b) => a - b);

  const n = sorted.length;

  return values.map((v) => {

    if (n <= 1) return 50;

    // count strictly below + half of ties

    let below = 0;

    let ties = 0;

    for (const s of sorted) {

      if (s < v) below++;

      else if (s === v) ties++;

    }

    return Math.round(((below + ties / 2) / n) * 1000) / 10;

  });

}

function rating(score: number): string {

  if (score >= 90) return "Leader";

  if (score >= 75) return "Strong";

  if (score >= 50) return "Neutral";

  if (score >= 25) return "Weak";

  return "Lagging";

}

function category(beat3m: number | null): string {

  if (beat3m == null) return "—";

  if (beat3m >= 20) return "Strong Outperformer";

  if (beat3m >= 5) return "Outperformer";

  if (beat3m > -5) return "In Line";

  if (beat3m >= -20) return "Underperformer";

  return "Weak";

}

/**

 * Latest N bars per symbol from ohlcv_daily. One query for every stock

 * (window function) instead of one query per symbol. onlySymbols lets

 * the caller restrict to listed stocks; index symbols are excluded by

 * the kind='stock' filter in listStockSymbols — but bars for symbols

 * not in that list are simply not requested.

 */

async function fetchBars(symbols: string[], perSymbol: number): Promise<Map<string, Bar[]>> {

  const out = new Map<string, Bar[]>();

  if (!symbols.length) return out;

  const ph = symbols.map(() => "?").join(",");

  const rows = (await queryRows(

    `SELECT symbol, trade_date, close FROM (

       SELECT symbol, trade_date, close,

              ROW_NUMBER() OVER (PARTITION BY symbol ORDER BY trade_date DESC) AS rn

       FROM ohlcv_daily

       WHERE symbol IN (${ph}) AND close IS NOT NULL AND close > 0

     ) WHERE rn <= ? ORDER BY symbol, trade_date ASC`,

    [...symbols, perSymbol],

  )) as any[];

  for (const r of rows) {

    const sym = String(r.symbol);

    if (!out.has(sym)) out.set(sym, []);

    out.get(sym)!.push({ tradeDate: String(r.trade_date), close: Number(r.close) });

  }

  return out;

}

let _fundSector: Map<string, string> | null = null;

/** Sector/company names from seed/company_fundamentals.json (free local

 *  file, refreshed by the fundamentals job). Fallback only. */

function fundSectors(): Map<string, string> {

  if (_fundSector) return _fundSector;

  _fundSector = new Map();

  try {

    const fs = require("node:fs") as typeof import("node:fs");

    const path = require("node:path") as typeof import("node:path");

    const p = path.join(process.cwd(), "seed", "company_fundamentals.json");

    if (fs.existsSync(p)) {

      const arr = JSON.parse(fs.readFileSync(p, "utf-8")) as Array<any>;

      for (const r of arr) {

        if (r?.symbol && r?.sector) _fundSector.set(String(r.symbol).toUpperCase(), String(r.sector));

      }

    }

  } catch {}

  return _fundSector;

}

export async function computeRelativeStrength(): Promise<{

  rows: RelativeStrengthRow[];

  asOf: string | null;

  indexAsOf: string | null;

  indexClose: number | null;

  universe: number;

  windowCounts: Record<string, number>;

  excludedCount: number;

  notes: string[];

}> {

  const notes: string[] = [];

  const allStockList = await listStockSymbols();

  // Ordinary listed stocks only: promoter shares, rights, mutual funds

  // and debentures are different instruments (their prices barely move,

  // so they produced fake "leaders"). Name-based, matching symbol-sync.

  const isExcludedInstrument = (name: string, symbol: string): boolean => {

    const n = name.toLowerCase();

    if (n.includes("promoter") || n.includes("promotor")) return true;

    if (n.includes("mutual fund") || n.includes("right share") || n.includes("rights issue")) return true;

    if (/debenture/i.test(n)) return true;

    if (/PO$/.test(symbol) && n.length > 0 && !n.includes("ordinary")) return true;

    return false;

  };

  const stockList = allStockList.filter((s) => !isExcludedInstrument(s.name ?? "", s.symbol));

  const excludedCount = allStockList.length - stockList.length;

  const bySymbol = new Map(stockList.map((s) => [s.symbol, s]));

  const symbols = stockList.map((s) => s.symbol);

  // NEPSE index bars (the benchmark). Index symbols in ohlcv_daily are

  // stored under their name (e.g. "NEPSE Index" / "NEPSE"). Try the

  // common spellings; without a benchmark nothing is ranked.

  // The benchmark is stored under more than one spelling ("NEPSE" from an

  // older writer, "NEPSE INDEX" from the index backfill). Taking the first

  // one that has enough bars silently picked the frozen series, so every

  // stock was dated to that old day. Take the series whose last bar is the

  // most recent instead; preference order only breaks a tie.

  let indexBars: Bar[] = [];

  for (const candidate of BENCHMARK_ALIASES) {

    const m = await fetchBars([candidate], 600);

    const bars = m.get(candidate);

    if (!bars || bars.length < 64) continue;

    const lastDate = bars[bars.length - 1].tradeDate;

    const chosenLast = indexBars.length ? indexBars[indexBars.length - 1].tradeDate : "";

    if (lastDate > chosenLast) indexBars = bars;

  }

  if (indexBars.length < 64) {

    notes.push("NEPSE index bars not found in the chart database — cannot rank stocks without the benchmark.");

    return {

      rows: [],

      asOf: null,

      indexAsOf: null,

      indexClose: null,

      universe: symbols.length,

      windowCounts: {},

      excludedCount,

      notes,

    };

  }

  const indexByDate = new Map(indexBars.map((b) => [b.tradeDate, b.close]));

  const indexLast = indexBars[indexBars.length - 1];

  // Index return between two dates (both must exist in the index

  // series). The stock window start/end dates drive the span, so a

  // suspended stock compares over the exact same calendar window.

  const idxRetBetween = (startDate: string, endDate: string): number | null => {

    const base = indexByDate.get(startDate);

    const last = indexByDate.get(endDate);

    if (base == null || last == null || !(base > 0)) return null;

    return ((last - base) / base) * 100;

  };

  const maxSessions = 252;

  const barsBySymbol = await fetchBars(symbols, maxSessions + 2);

  // 1) Per-stock window returns and Beat NEPSE values.

  type Work = {

    symbol: string;

    close: number;

    dayPct: number | null;

    high52: number | null;

    low52: number | null;

    tradeDate: string;

    rets: Record<string, number | null>;

    beats: Record<string, number | null>;

    trend: number | null;

  };

  const work: Work[] = [];

  for (const sym of symbols) {

    const rawBars = barsBySymbol.get(sym);

    if (!rawBars || rawBars.length < 2) continue;

    // Align to the index calendar: keep only dates the index also has.

    // A stock suspended for weeks otherwise compares its 63rd bar

    // (older date) against the index's 63rd bar (newer date) — mixed

    // windows, wrong beat values, and most stocks dropped.

    const bars = rawBars.filter((b) => indexByDate.has(b.tradeDate));

    if (bars.length < 2) continue;

    barsBySymbol.set(sym, bars);

        const last = bars[bars.length - 1];

    const high52 = bars.length ? Math.max(...bars.map((b) => b.close)) : null;

    const low52 = bars.length ? Math.min(...bars.map((b) => b.close)) : null;

    // Ranked universe = stocks that traded on the index's last date.

    // A symbol whose last stored bar is months/years old (delisted,

    // merged, frozen) must not rank: NepseAlpha uses the same rule

    // (their universe is ~270; ours with this rule is ~269).

    if (last.tradeDate !== indexLast.tradeDate) continue;

    // 6M history is required to rank (trend = mean of 3M and 6M beats).

    if (bars.length < 127) continue;

    const prev = bars[bars.length - 2];

    const dayPct = prev.close > 0 ? ((last.close - prev.close) / prev.close) * 100 : null;

    const rets: Record<string, number | null> = {};

    const beats: Record<string, number | null> = {};

    const beatVals: number[] = [];

    for (const w of WINDOWS) {

      const r = ret(bars, w.sessions);

      const startBar = bars.length > w.sessions ? bars[bars.length - 1 - w.sessions] : null;

      const ir = startBar ? idxRetBetween(startBar.tradeDate, last.tradeDate) : null;

      rets[w.key] = r;

      beats[w.key] = r != null && ir != null ? r - ir : null;

      if (beats[w.key] != null) beatVals.push(beats[w.key] as number);

    }

    // Trend = average of the 3M and 6M beats only (9M/12M are display

    // columns). Both legs exist here: bars.length >= 127 and the index

    // span was checked per window above.

    if (beats["3m"] == null || beats["6m"] == null) continue;

    const trend = (beats["3m"] + beats["6m"]) / 2;

    void beatVals;

    work.push({ symbol: sym, close: last.close, dayPct, tradeDate: last.tradeDate, rets, beats, trend, high52, low52 });

  }

  if (!work.length) {

    notes.push("No stock has enough stored bars for a 3M window yet.");

    return {

      rows: [],

      asOf: indexLast.tradeDate,

      indexAsOf: indexLast.tradeDate,

      indexClose: indexLast.close,

      universe: symbols.length,

      windowCounts: {},

      excludedCount,

      notes,

    };

  }

  // 2) RS score by rank position: score = (N - rank + 1) / N * 100.

  // Rank 1 gets 100, then steps of 100/N — the same definition

  // NepseAlpha publishes ("Average trend of 3 & 6 months, Percentile

  // Rank"), verified against their live table.

  const byTrend = [...work].sort((a, b) => (b.trend as number) - (a.trend as number));

  const n = byTrend.length;

  byTrend.forEach((w, i) => (w as any).score = Math.round(((n - i) / n) * 10000) / 100);

  // 3) 5-session score change needs history before the latest bar.

  // Recompute the trend as of 5 sessions ago for stocks with bars to

  // spare, then percentile it against the same current-date universe

  // is wrong (different date) — instead percentile against trends

  // computed as-of that older date. One extra pass over cached bars.

  const deltaBySymbol = new Map<string, number>();

  {

    // Both scores must come from the SAME set of stocks and the SAME scoring

    // rule, otherwise the difference mixes two percentile scales and shows

    // large fake moves. So: take the stocks that can be scored 5 sessions

    // ago (trend needs 127 bars before the cut, i.e. 132 aligned bars now),

    // then percentile today's trend and the older trend inside that one set.

    const older: Array<{ symbol: string; trendOld: number; trendNow: number }> = [];

    for (const w of work) {

      const bars = barsBySymbol.get(w.symbol);

      if (!bars || bars.length < 132) continue;

      const sub = bars.slice(0, bars.length - 5);

      const endDate = sub[sub.length - 1].tradeDate;

      const beat3 = ret(sub, 63);

      const beat6 = ret(sub, 126);

      const start3 = sub.length > 63 ? sub[sub.length - 1 - 63] : null;

      const start6 = sub.length > 126 ? sub[sub.length - 1 - 126] : null;

      const ir3 = start3 ? idxRetBetween(start3.tradeDate, endDate) : null;

      const ir6 = start6 ? idxRetBetween(start6.tradeDate, endDate) : null;

      if (beat3 == null || beat6 == null || ir3 == null || ir6 == null) continue;

      const b3 = beat3 - ir3;

      const b6 = beat6 - ir6;

      older.push({ symbol: w.symbol, trendOld: (b3 + b6) / 2, trendNow: w.trend as number });

    }

    if (older.length >= 2) {

      const m = older.length;

      const byOld = [...older].sort((a, b) => b.trendOld - a.trendOld);

      const byNow = [...older].sort((a, b) => b.trendNow - a.trendNow);

      const oldScore = new Map<string, number>();

      const nowScore = new Map<string, number>();

      byOld.forEach((o, i) => oldScore.set(o.symbol, ((m - i) / m) * 100));

      byNow.forEach((o, i) => nowScore.set(o.symbol, ((m - i) / m) * 100));

      for (const o of older) {

        const d = Math.round(((nowScore.get(o.symbol) as number) - (oldScore.get(o.symbol) as number)) * 10) / 10;

        deltaBySymbol.set(o.symbol, d);

      }

    }

  }

  // 4) Rank by score desc (trend desc tiebreak), build rows.

  const ranked = [...work].sort((a, b) => {

    const d = ((b as any).score as number) - ((a as any).score as number);

    if (d !== 0) return d;

    return (b.trend as number) - (a.trend as number);

  });

  const rows: RelativeStrengthRow[] = ranked.map((w, i) => {

    const meta = bySymbol.get(w.symbol);

    const score = (w as any).score as number;

    return {

      symbol: w.symbol,

      company_name: meta?.name ?? w.symbol,

      sector: meta?.sector ?? fundSectors().get(w.symbol.toUpperCase()) ?? null,

            close: w.close,

      dayPct: w.dayPct != null ? Math.round(w.dayPct * 100) / 100 : null,

      high52: w.high52,

      low52: w.low52,

      rank: i + 1,

      rsScore: score,

      rsRating: rating(score),

      rsDelta5d: deltaBySymbol.get(w.symbol) ?? null,

      category: category(w.beats["3m"]),

      beat3m: w.beats["3m"],

      beat6m: w.beats["6m"],

      beat9m: w.beats["9m"],

      beat12m: w.beats["12m"],

      ret3m: w.rets["3m"],

      ret6m: w.rets["6m"],

      ret9m: w.rets["9m"],

      ret12m: w.rets["12m"],

      tradeDate: w.tradeDate,

    };

  });

  const asOf = rows.length ? rows.reduce((m, r) => (r.tradeDate > m ? r.tradeDate : m), rows[0].tradeDate) : indexLast.tradeDate;

  const windowCounts: Record<string, number> = {};

  for (const w of WINDOWS) {

    windowCounts[w.key] = rows.filter((r) => (r as any)[`beat${w.key}`] != null).length;

  }

  return {

    rows,

    asOf,

    indexAsOf: indexLast.tradeDate,

    indexClose: indexLast.close,

    universe: symbols.length,

    windowCounts,

    excludedCount,

    notes,

  };

}
