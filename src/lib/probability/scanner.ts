import "server-only";

// ─── Probability scanner (server) ───────────────────────────────────────────

// Loads each stock ONCE (full lifetime daily bars), computes features once,

// then builds the watchlist. Historical events for calibration come from the

// same loaded bars — no second load, no duplicate calculation. The result is

// cached in memory for 10 minutes and persisted to probability_forecasts so

// past forecasts can be evaluated against real future sessions.

import { findSymbol, getDailyBars, listStockSymbols } from "@/lib/charting/store";

import { adjustedBars, type CorporateAction } from "@/lib/level-trading/adjust";

import { actualTradingDays, addActualTradingDays } from "@/lib/level-trading/calendarData";

import { STRATEGY_CONFIG } from "@/lib/level-trading/config";

import { assessDataQuality, cleanBars } from "@/lib/level-trading/dataQuality";

import { queryRows } from "@/lib/charting/store";

import { loadLatestScan } from "@/lib/level-trading/picksStore";

import type { Bar } from "@/lib/level-trading/types";

import {

  HORIZONS,

  MIN_BARS_FOR_FEATURES,

  PROBABILITY_VERSION,

  buildIndexContext,

  buildSeries,

  calibrateBands,

  dataConfidence,

  eventsForSymbol,

  featuresAt,

  probabilityForScore,

  regimeAt,

  type BacktestEvent,

  type Calibration,

  type Horizon,

} from "./engine";

import { evaluatePending, saveForecasts, loadStoredOverview, saveStoredOverview, loadDuePending, markForecastsEvaluated } from "./store";

import type { ProbabilityForecast, ProbabilityOverview } from "./types";

import { queryRows as qr } from "@/lib/charting/store";

const MAX_HISTORY_BARS = 8000;

const TEST_FRACTION = 0.3; // last 30% of pooled events = held-out test period

const MIN_SCORE_COVERAGE = 0.5;

let memCache: { key: string; at: number; result: ProbabilityOverview } | null = null;

function toBars(rows: Array<{ tradeDate: string; open: number | null; high: number | null; low: number | null; close: number | null; volume: number | null }>): Bar[] {

  return rows

    .filter((r) => r.close !== null && r.close > 0)

    .map((r) => ({

      date: r.tradeDate,

      open: r.open ?? r.close!,

      high: r.high ?? r.close!,

      low: r.low ?? r.close!,

      close: r.close!,

      volume: r.volume ?? 0,

    }));

}

async function corporateActions(symbol: string): Promise<CorporateAction[]> {

  try {

    return (await qr(

      "SELECT symbol, action, ratio_pct AS bonus_pct, cash_per_share, ex_date AS book_closure_date FROM corporate_actions WHERE symbol = ? ORDER BY ex_date",

      [symbol],

    )) as CorporateAction[];

  } catch {

    return [];

  }

}

type Loaded = {

  symbol: string;

  name: string;

  sector: string | null;

  bars: Bar[];

  completenessPct: number;

  series: ReturnType<typeof buildSeries>;

};

async function loadSymbol(symbol: string, name: string, sector: string | null): Promise<Loaded | null> {

  const rows = await getDailyBars(symbol, 0, 0, MAX_HISTORY_BARS).catch(() => []);

  const raw = cleanBars(toBars(rows));

  if (!raw.length) return null;

  const actions = await corporateActions(symbol);

  const bars = adjustedBars(raw, actions).bars;

  const quality = assessDataQuality(bars, STRATEGY_CONFIG.universe.minHistoryDays);

  return { symbol, name, sector, bars, completenessPct: quality.completenessPct, series: buildSeries(bars) };

}

/** Load every listed stock in a few big queries instead of one query per

 *  symbol. Same bars, same order (trade_date ASC), same filtering. */

async function loadAllSymbols(

  symbols: Array<{ symbol: string; name: string; sector: string | null }>,

): Promise<Loaded[]> {

  const bySymbol = new Map<string, Bar[]>();

  const CHUNK_SYMS = 100;

  for (let start = 0; start < symbols.length; start += CHUNK_SYMS) {

    const chunk = symbols.slice(start, start + CHUNK_SYMS);

    const ph = chunk.map(() => "?").join(", ");

    const rows = (await queryRows(

      `SELECT symbol, trade_date, open, high, low, close, volume FROM ohlcv_daily

       WHERE symbol IN (${ph}) AND close IS NOT NULL AND close > 0

       ORDER BY symbol, trade_date ASC`,

      chunk.map((c) => c.symbol),

    ).catch(() => [])) as Array<{ symbol: string; trade_date: string; open: number | null; high: number | null; low: number | null; close: number | null; volume: number | null }>;

    for (const r of rows) {

      const sym = String(r.symbol);

      if (!bySymbol.has(sym)) bySymbol.set(sym, []);

      bySymbol.get(sym)!.push({

        date: String(r.trade_date),

        open: (r.open ?? r.close) as number,

        high: (r.high ?? r.close) as number,

        low: (r.low ?? r.close) as number,

        close: r.close as number,

        volume: (r.volume ?? 0) as number,

      });

    }

  }

  const actionsBySymbol = new Map<string, CorporateAction[]>();

  try {

    const arows = (await queryRows(

      "SELECT symbol, action, ratio_pct AS bonus_pct, cash_per_share, ex_date AS book_closure_date FROM corporate_actions ORDER BY ex_date",

    ).catch(() => [])) as Array<any>;

    for (const a of arows as any[]) {

      const sym = String(a.symbol);

      if (!actionsBySymbol.has(sym)) actionsBySymbol.set(sym, []);

      actionsBySymbol.get(sym)!.push(a as CorporateAction);

    }

  } catch { /* no actions rows: unadjusted bars */ }

  const out: Loaded[] = [];

  for (const sym of symbols) {

    const raw0 = bySymbol.get(sym.symbol);

    if (!raw0?.length) continue;

    const raw = cleanBars(raw0);

    if (!raw.length) continue;

    const bars = adjustedBars(raw, actionsBySymbol.get(sym.symbol) ?? []).bars;

    const quality = assessDataQuality(bars, STRATEGY_CONFIG.universe.minHistoryDays);

    out.push({ symbol: sym.symbol, name: sym.name, sector: sym.sector, bars, completenessPct: quality.completenessPct, series: buildSeries(bars) });

  }

  return out;

}

const CATEGORY_LABEL: Record<ProbabilityForecast["category"], string> = {

  HIGH_POTENTIAL: "HIGH POTENTIAL",

  MODERATE_POTENTIAL: "MODERATE POTENTIAL",

  EARLY_SETUP: "EARLY SETUP",

  LOW_POTENTIAL: "LOW POTENTIAL",

  NOT_ENOUGH_DATA: "NOT ENOUGH DATA",

};

const DIRECTION_LABEL: Record<string, string> = {

  likely_upside: "Likely upside",

  possible_upside: "Possible upside",

  neutral: "Neutral — no clear edge",

  likely_downside: "Likely downside",

};

function directionOf(score: number | null): ProbabilityForecast["direction"] {

  if (score === null) return "neutral";

  if (score >= 0.3) return "likely_upside";

  if (score > 0.08) return "possible_upside";

  if (score < -0.25) return "likely_downside";

  return "neutral";

}

function categoryOf(score: number | null, bars: number, coverage: number): ProbabilityForecast["category"] {

  if (score === null || bars < MIN_BARS_FOR_FEATURES || coverage < MIN_SCORE_COVERAGE) return "NOT_ENOUGH_DATA";

  if (score >= 0.45) return "HIGH_POTENTIAL";

  if (score >= 0.25) return "MODERATE_POTENTIAL";

  if (score >= 0.1) return "EARLY_SETUP";

  return "LOW_POTENTIAL";

}

function swingLow(bars: Bar[], t: number, lookback = 10): number | null {

  if (t < 1) return null;

  const w = bars.slice(Math.max(0, t - lookback + 1), t + 1);

  return w.length ? Math.min(...w.map((b) => b.low)) : null;

}

function swingHigh(bars: Bar[], t: number, lookback = 20): number | null {

  if (t < 1) return null;

  const w = bars.slice(Math.max(0, t - lookback + 1), t + 1);

  return w.length ? Math.max(...w.map((b) => b.high)) : null;

}

function whyText(l: Loaded, t: number, f: ReturnType<typeof featuresAt>): ProbabilityForecast["why"] {

  const positives: string[] = [];

  const risks: string[] = [];

  const comp = f.components;

  if ((comp.trendStructure ?? -9) >= 0.3) positives.push("Price is above its 50-day and 200-day averages — the long trend is up.");

  else if ((comp.trendStructure ?? 9) <= -0.3) risks.push("Price is below its long-term averages — the trend is down.");

  if ((comp.rsiMomentum ?? -9) >= 0.3) positives.push(`Momentum is improving (RSI ${f.rsi14?.toFixed(0) ?? "—"}).`);

  else if ((comp.rsiMomentum ?? 9) <= -0.3) risks.push(`Momentum is weak (RSI ${f.rsi14?.toFixed(0) ?? "—"}).`);

  if ((comp.macdMomentum ?? -9) >= 0.3) positives.push("MACD momentum is positive and rising.");

  else if ((comp.macdMomentum ?? 9) <= -0.3) risks.push("MACD momentum is negative.");

  if ((comp.relativeStrength ?? -9) >= 0.3) positives.push("The stock is stronger than the index over 63 sessions.");

  else if ((comp.relativeStrength ?? 9) <= -0.3) risks.push("The stock is weaker than the index over 63 sessions.");

  if ((comp.breakoutProximity ?? -9) >= 0.5) positives.push("Price is close to its 20-session high — a breakout is possible if volume confirms.");

  if (f.prevBreakout === "success") positives.push("The last breakout held up (past breakouts tended to work).");

  if (f.prevBreakout === "failure") risks.push("The last breakout failed (past breakouts tended to fail).");

  if (f.limitLocks60 > 0) risks.push(`${f.limitLocks60} limit-locked session(s) in the last 60 — execution may be hard.`);

  if (f.gapDays60 > 3) risks.push(`${f.gapDays60} large gap days in 60 sessions — overnight risk is high.`);

  if (f.atrPct !== null && f.atrPct > 5) risks.push(`High volatility (ATR ${f.atrPct.toFixed(1)}% of price).`);

  const volume =

    f.vol5vs20 === null

      ? "Volume data is not available."

      : f.vol5vs20 >= 1.5

        ? `Volume is expanding: the last 5 sessions averaged ${f.vol5vs20.toFixed(1)}× the 20-session average.`

        : f.vol5vs20 >= 1.1

          ? `Volume is a little above average (${f.vol5vs20.toFixed(1)}×).`

          : f.vol5vs20 < 0.7

            ? `Volume is low (${f.vol5vs20.toFixed(1)}× average) — conviction is weak.`

            : `Volume is normal (${f.vol5vs20.toFixed(1)}× average).`;

  const breakout =

    f.distToHigh20Pct !== null && f.distToHigh20Pct >= -3

      ? `Price is within ${Math.abs(f.distToHigh20Pct).toFixed(1)}% of its 20-session high. A close above that high would confirm a breakout.`

      : f.distToHigh20Pct !== null

        ? `Price is ${Math.abs(f.distToHigh20Pct).toFixed(1)}% below its 20-session high — no breakout is imminent.`

        : "Not enough data to judge a breakout.";

  const unconfirmed: string[] = [];

  if ((comp.volume ?? 9) < 0.3) unconfirmed.push("Volume expansion is not confirmed yet.");

  if (f.adx14 !== null && f.adx14 < 20) unconfirmed.push(`Trend strength is low (ADX ${f.adx14.toFixed(0)}).`);

  if (f.indexRegime === "bearish") unconfirmed.push("The market regime is bearish — most setups fail in this regime.");

  if (f.distToHigh20Pct !== null && f.distToHigh20Pct < -3) unconfirmed.push("Price has not reached a breakout level.");

  const weakBelow = swingLow(l.bars, t, 10);

  const wrongWhen: string[] = [];

  if (weakBelow !== null) wrongWhen.push(`A close below ${weakBelow.toFixed(2)} (recent swing low) breaks the setup.`);

  wrongWhen.push("If the NEPSE index breaks down, this forecast is likely wrong.");

  return {

    selected: positives.length ? positives[0] : "This stock was kept in the list because its data passed the quality check; its technical score is low.",

    positives: positives.length ? positives : ["No strong positive signal right now."],

    volume,

    breakout,

    risks,

    unconfirmed,

    wrongWhen,

    weakBelow,

  };

}

export async function runProbabilityScan(opts: { force?: boolean } = {}): Promise<ProbabilityOverview> {

  const indexInfo = await findSymbol("NEPSE INDEX").catch(() => null);

  void indexInfo;

  const idxRows = await getDailyBars("NEPSE INDEX", 0, 0, 9000).catch(() => []);

  const indexBars = cleanBars(toBars(idxRows));

  const asOf = indexBars.at(-1)?.date ?? new Date().toISOString().slice(0, 10);

  const days = await actualTradingDays().catch(() => indexBars.map((b) => b.date));

  const nextSession = days.find((d) => d > asOf) ?? null;

  const sessionAfter = (h: Horizon) => {

    const after = days.filter((d) => d > asOf);

    return after[Math.min(h - 1, after.length - 1)] ?? null;

  };

  const idx = buildIndexContext(indexBars);

  const indexRegimeNow = regimeAt(idx, asOf);

  const symbols = await listStockSymbols();

  const scanned0 = symbols.length;

  let scanned = scanned0;

  let notEnough = 0;

  const allLoaded = await loadAllSymbols(symbols);

  const loaded: Loaded[] = [];

  for (const l of allLoaded) {

    if (l.bars.length < STRATEGY_CONFIG.universe.minHistoryDays) { notEnough++; continue; }

    loaded.push(l);

  }

  notEnough += Math.max(0, scanned0 - allLoaded.length);

  // Sector median 63d returns (as-of only, for the latest features).

  const sectorMedian63 = new Map<string, number | null>();

  {

    const bySector = new Map<string, number[]>();

    for (const l of loaded) {

      if (!l.sector) continue;

      const f = featuresAt(l.bars, l.series, l.bars.length - 1, { index: idx });

      if (f.relStrength63 !== null) {

        // relStrength63 here is stock−index; recover stock return via index ret

        const idxRet = idx.ret63At.get(asOf) ?? 0;

        if (!bySector.has(l.sector)) bySector.set(l.sector, []);

        bySector.get(l.sector)!.push(f.relStrength63 + idxRet);

      }

    }

    for (const [sec, xs] of bySector) {

      const sorted = [...xs].sort((a, b) => a - b);

      sectorMedian63.set(sec, sorted.length ? sorted[Math.floor(sorted.length / 2)] : null);

    }

  }

  // ── Pooled historical events → calibration per horizon (last 30% = test) ──

  const eventsByHorizon = new Map<Horizon, BacktestEvent[]>();

  for (const h of HORIZONS) eventsByHorizon.set(h, []);

  let analysed = 0;

  for (const l of loaded) {

    if (l.bars.length < MIN_BARS_FOR_FEATURES) continue;

    analysed++;

    for (const h of HORIZONS) {

      const ev = eventsForSymbol(l.bars, l.series, h, { index: idx });

      eventsByHorizon.get(h)!.push(...ev);

    }

  }

  const calibrations = new Map<Horizon, Calibration>();

  for (const h of HORIZONS) {

    const evs = eventsByHorizon.get(h)!.sort((a, b) => a.date.localeCompare(b.date));

    const splitIdx = Math.floor(evs.length * (1 - TEST_FRACTION));

    const testStart = evs.length ? (evs[splitIdx]?.date ?? evs[evs.length - 1].date) : asOf;

    calibrations.set(h, calibrateBands(evs, h, testStart));

  }

  // Level Trading states (read-only, from the stored scan).

  const ltStatus = new Map<string, ProbabilityForecast["levelTradingStatus"]>();

  try {

    const scan = await loadLatestScan(STRATEGY_CONFIG.version).catch(() => null);

    if (scan) {

      for (const p of scan.picks) ltStatus.set(p.symbol, "BUY CONFIRMED");

      for (const s of scan.skipped) {

        if (ltStatus.has(s.symbol)) continue;

        ltStatus.set(s.symbol, s.rule === "R5" ? "WATCH" : s.rule === "R4" ? "WAIT" : "BLOCKED");

      }

    }

  } catch {

    /* Level Trading state is optional context */

  }

  // Cross-check: a symbol's own bars may end before the index (suspended).

  const forecasts: ProbabilityForecast[] = [];

  const persistRows: Array<Parameters<typeof saveForecasts>[1][number]> = [];

  for (const l of loaded) {

    const t = l.bars.length - 1;

    const bar = l.bars[t];

    // Only forecast from a stock whose own last bar is the latest session.

    const stale = bar.date !== asOf;

    const f = stale

      ? null

      : featuresAt(l.bars, l.series, t, {

          index: idx,

          sectorMedian63: l.sector ? (sectorMedian63.get(l.sector) ?? null) : null,

        });

    const score = f?.score ?? null;

    const coverage = f?.coverage ?? 0;

    const category = categoryOf(score, l.bars.length, coverage);

    const conf = dataConfidence(l.bars.length, l.completenessPct);

    const cal1 = calibrations.get(1)!;

    const probPct = score !== null ? probabilityForScore(cal1, score) : null;

    const dir = directionOf(score);

    const why = f

      ? whyText(l, t, f)

      : {

          selected: stale

            ? `This stock last traded on ${bar.date}; it is too stale to forecast.`

            : "Not enough real history to analyse this stock.",

          positives: [] as string[],

          risks: [] as string[],

          volume: "Volume data is not available.",

          breakout: "Not enough data to judge a breakout.",

          unconfirmed: [] as string[],

          wrongWhen: [] as string[],

          weakBelow: null as number | null,

        };

    const support = swingLow(l.bars, t, 10);

    const resistance = swingHigh(l.bars, t, 20);

    const atr = f?.atr14 ?? null;

    const entryZone =

      atr !== null && atr > 0 && category !== "NOT_ENOUGH_DATA" && category !== "LOW_POTENTIAL"

        ? { low: Math.round((bar.close - atr * 0.3) * 100) / 100, high: Math.round((bar.close + atr * 0.3) * 100) / 100 }

        : null;

    const invalidation = support !== null && atr !== null ? Math.round((support - atr * 0.25) * 100) / 100 : support;

    const horizons: ProbabilityForecast["horizons"] = {};

    for (const h of HORIZONS) {

      horizons[String(h)] = {

        targetDate: sessionAfter(h),

        probabilityPct: score !== null ? probabilityForScore(calibrations.get(h)!, score) : null,

        direction: dir,

      };

    }

    const mainRisk =

      why.risks[0] ??

      (f?.indexRegime === "bearish"

        ? "Bearish market regime — even good stocks often fall."

        : "No breakout confirmation yet; price can reverse at resistance.");

    forecasts.push({

      symbol: l.symbol,

      name: l.name,

      sector: l.sector,

      lastPrice: bar.close,

      lastDate: bar.date,

      forecastDate: asOf,

      nextSessionDate: nextSession,

      horizons,

      primaryHorizon: 1,

      score,

      probabilityPct: probPct,

      probabilityStatus: stale || category === "NOT_ENOUGH_DATA" ? "not_enough_data" : probPct !== null ? "validated" : "not_validated",

      category: stale ? "NOT_ENOUGH_DATA" : category,

      categoryLabel: stale ? "NOT ENOUGH DATA" : CATEGORY_LABEL[category],

      direction: dir,

      directionLabel: DIRECTION_LABEL[dir],

      dataConfidence: conf,

      bars: l.bars.length,

      completenessPct: l.completenessPct,

      indexRegime: f?.indexRegime ?? indexRegimeNow,

      expectedSetup:

        (f?.distToHigh20Pct ?? 99) >= -3 && (f?.vol5vs20 ?? 0) >= 1.2

          ? "Possible breakout"

          : (f?.components.trendStructure ?? -9) >= 0.3

            ? "Uptrend pullback"

            : "No clear setup",

      support,

      resistance,

      entryZone,

      invalidation,

      mainRisk,

      reasons: why.positives,

      risks: why.risks.length ? why.risks : [mainRisk],

      why,

      indicators: f

        ? {

            sma20: f.sma20, sma50: f.sma50, sma200: f.sma200, ema12: f.ema12, ema26: f.ema26,

            rsi14: f.rsi14, macdHist: f.macdHist, adx14: f.adx14, atr14: f.atr14, atrPct: f.atrPct,

            vol5vs20: f.vol5vs20, obvSlope20: f.obvSlope20, upDayShare20: f.upDayShare20,

            distToHigh20Pct: f.distToHigh20Pct, rangeCompression: f.rangeCompression,

            prevBreakout: f.prevBreakout, relStrength63: f.relStrength63, sectorRel63: f.sectorRel63,

            gapDays60: f.gapDays60, limitLocks60: f.limitLocks60, components: f.components, coverage: f.coverage,

          }

        : {

            sma20: null, sma50: null, sma200: null, ema12: null, ema26: null, rsi14: null,

            macdHist: null, adx14: null, atr14: null, atrPct: null, vol5vs20: null, obvSlope20: null,

            upDayShare20: null, distToHigh20Pct: null, rangeCompression: null, prevBreakout: null,

            relStrength63: null, sectorRel63: null, gapDays60: 0, limitLocks60: 0, components: {}, coverage: 0,

          },

      calibration: {

        validated: cal1.validated,

        calibrationEvents: cal1.calibrationEvents,

        testEvents: cal1.testEvents,

        calibrationFrom: cal1.calibrationFrom,

        calibrationTo: cal1.calibrationTo,

        testFrom: cal1.testFrom,

        testTo: cal1.testTo,

        brierTest: cal1.brierTest,

        directionalAccuracyTestPct: cal1.directionalAccuracyTestPct,

        falsePositiveRateTestPct: cal1.falsePositiveRateTestPct,

        baseRateTestPct: cal1.baseRateTestPct,

      },

      levelTradingStatus: ltStatus.get(l.symbol) ?? "UNKNOWN",

      updatedAt: new Date().toISOString(),

    });

    if (!stale && category !== "NOT_ENOUGH_DATA") {

      for (const h of HORIZONS) {

        persistRows.push({

          symbol: l.symbol,

          horizon: h,

          targetSessionDate: sessionAfter(h),

          referencePrice: bar.close,

          score,

          probabilityPct: probabilityForScore(calibrations.get(h)!, score ?? 0),

          category: category as never,

          direction: dir,

        });

      }

    }

  }

  // Sort: validated probability desc (null last), then score desc.

  forecasts.sort((a, b) => {

    const pa = a.probabilityPct ?? -1;

    const pb = b.probabilityPct ?? -1;

    if (pa !== pb) return pb - pa;

    return (b.score ?? -9) - (a.score ?? -9);

  });

  const counts = { high: 0, moderate: 0, early: 0, low: 0, notEnough: 0 };

  for (const fc of forecasts) {

    if (fc.category === "HIGH_POTENTIAL") counts.high++;

    else if (fc.category === "MODERATE_POTENTIAL") counts.moderate++;

    else if (fc.category === "EARLY_SETUP") counts.early++;

    else if (fc.category === "LOW_POTENTIAL") counts.low++;

    else counts.notEnough++;

  }

  notEnough += counts.notEnough;

  const cal1 = calibrations.get(1)!;

  const result: ProbabilityOverview = {

    generatedAt: Date.now(),

    asOfDate: asOf,

    nextSessionDate: nextSession,

    regime: indexRegimeNow,

    regimeNote:

      indexRegimeNow === "bullish"

        ? "Index is above its 50-day and 200-day averages."

        : indexRegimeNow === "bearish"

          ? "Index is below its 50-day and 200-day averages."

          : indexRegimeNow === "sideways"

            ? "Index is between its long-term averages."

            : "Not enough index history.",

    scanned,

    analysed,

    notEnoughData: notEnough,

    counts,

    calibration: cal1.validated

      ? {

          validated: true,

          calibrationEvents: cal1.calibrationEvents,

          testEvents: cal1.testEvents,

          calibrationFrom: cal1.calibrationFrom,

          calibrationTo: cal1.calibrationTo,

          testFrom: cal1.testFrom,

          testTo: cal1.testTo,

          brierTest: cal1.brierTest,

          directionalAccuracyTestPct: cal1.directionalAccuracyTestPct,

          falsePositiveRateTestPct: cal1.falsePositiveRateTestPct,

          baseRateTestPct: cal1.baseRateTestPct,

        }

      : null,

    forecasts,

    note: cal1.validated

      ? `Probability validated out-of-sample (1-session). ${cal1.testEvents} test events. This is a probability, not a guarantee.`

      : `PROBABILITY NOT VALIDATED — calibration ${cal1.calibrationEvents} events, test ${cal1.testEvents} events (need ≥500 / ≥200). Only categories are shown.`,

  };

  // Persist forecasts + evaluate any that have matured (best effort).

  await saveForecasts(asOf, persistRows).catch(() => 0);

  await evaluatePendingFast().catch(() => ({ evaluated: 0, hits: 0 }));

  memCache = { key: `${PROBABILITY_VERSION}:${asOf}`, at: Date.now(), result };

  await saveStoredOverview(`${PROBABILITY_VERSION}:${asOf}`, JSON.stringify(result), Date.now()).catch(() => {});

  return result;

}

async function evaluatePendingFast(): Promise<{ evaluated: number; hits: number }> {

  const pending = await loadDuePending(10000);

  if (!pending.length) return { evaluated: 0, hits: 0 };

  const bySymbol = new Map<string, Set<string>>();

  for (const r of pending) {

    if (!bySymbol.has(r.symbol)) bySymbol.set(r.symbol, new Set());

    if (r.target_session_date) bySymbol.get(r.symbol)!.add(r.target_session_date);

  }

  const closeMap = new Map<string, number>();

  const syms = [...bySymbol.keys()];

  const CHUNK = 100;

  for (let start = 0; start < syms.length; start += CHUNK) {

    const chunk = syms.slice(start, start + CHUNK);

    const ph = chunk.map(() => "?").join(", ");

    const rows = (await queryRows(

      `SELECT symbol, trade_date, close FROM ohlcv_daily WHERE symbol IN (${ph}) AND close IS NOT NULL`,

      chunk,

    ).catch(() => [])) as Array<{ symbol: string; trade_date: string; close: number | null }>;

    const wanted = new Set(chunk.flatMap((sym) => [...(bySymbol.get(sym) ?? [])].map((d) => `${sym}|${d}`)));

    for (const r of rows) {

      const k = `${r.symbol}|${r.trade_date}`;

      if (wanted.has(k) && r.close !== null) closeMap.set(k, Number(r.close));

    }

  }

  const updates: Array<{ id: number; actualPrice: number; actualReturnPct: number; outcome: string }> = [];

  let hits = 0;

  for (const r of pending) {

    const actual = r.target_session_date ? closeMap.get(`${r.symbol}|${r.target_session_date}`) : undefined;

    if (actual === undefined || actual === null) continue;

    const ret = (actual / r.reference_price - 1) * 100;

    const predictedUp = r.direction === "possible_upside" || r.direction === "likely_upside";

    const outcome = predictedUp ? (ret > 0 ? "hit" : "miss") : ret <= 0 ? "hit" : "miss";

    if (outcome === "hit") hits++;

    updates.push({ id: r.id, actualPrice: actual, actualReturnPct: ret, outcome });

  }

  await markForecastsEvaluated(updates).catch(() => 0);

  return { evaluated: updates.length, hits };

}

let scanInFlight: Promise<ProbabilityOverview> | null = null;

export async function getProbabilityOverview(opts: { force?: boolean } = {}): Promise<ProbabilityOverview> {

  const now = Date.now();

  const freshMem = memCache && memCache.key.startsWith(PROBABILITY_VERSION) && now - memCache.at < 10 * 60 * 1000;

  if (!opts.force && freshMem) return memCache!.result;

  // Always serve the last good data immediately (memory or DB). A fresh

  // scan then runs in the background when it is stale or forced, so the

  // page never waits blank on a long scan. First ever load (no stored

  // data at all) still waits for the real scan.

  const stored = await loadStoredOverview().catch(() => null);

  let storedResult: ProbabilityOverview | null = null;

  if (stored?.overviewJson) {

    try { storedResult = JSON.parse(stored.overviewJson) as ProbabilityOverview; } catch { storedResult = null; }

  }

  const storedAt = stored?.generatedAt ?? 0;

  const storedFresh = storedResult !== null && now - storedAt < 10 * 60 * 1000;

  if (!opts.force && storedFresh) {

    memCache = { key: `${PROBABILITY_VERSION}:latest`, at: storedAt, result: storedResult! };

    return storedResult!;

  }

  if (!scanInFlight) {

    scanInFlight = runProbabilityScan(opts)

      .then((r) => { scanInFlight = null; return r; })

      .catch((e) => { scanInFlight = null; throw e; });

  }

  if (storedResult) {

    // Background refresh; keep serving the old data now.

    void scanInFlight.catch(() => {});

    if (!opts.force) memCache = { key: `${PROBABILITY_VERSION}:latest`, at: storedAt, result: storedResult };

    return storedResult!;

  }

  return scanInFlight;

}

/** Single-symbol forecast (reuses the overview computation; cached). */

export async function getProbabilityForSymbol(symbol: string): Promise<ProbabilityForecast | null> {

  const sym = symbol.trim().toUpperCase();

  const overview = await getProbabilityOverview();

  return overview.forecasts.find((f) => f.symbol === sym) ?? null;

}

