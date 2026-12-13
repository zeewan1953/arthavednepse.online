// ─── Walk-forward backtest for trade plans (anti-look-ahead) ────────────────
// For every historical day, the SAME rules that make today's plan are applied
// using only data up to that day (entry, stop, targets from data available at
// that moment). Outcomes are then read from later days. Costs (brokerage,
// SEBON, DP, CGT, slippage) and circuit-locked exit days are modelled.
// Train/test split is by time: the reported numbers come from the TEST window
// only, so the plan is never tuned on the period it is judged on.

import { calcFees } from "@/lib/demo/fees";
import { GATE, SLIPPAGE_PER_SIDE, CGT_SHORT_TERM, CIRCUIT_BAND_PCT } from "./tradePlanConfig";
import type { BacktestEvidence, PlanInput } from "./tradePlanTypes";
import { sma, ema } from "@/tactical-analysis/calculation/movingAverage";
import { rsi } from "@/tactical-analysis/calculation/rsi";
import { macd } from "@/tactical-analysis/calculation/macd";

type Bar = PlanInput["candles"][number];

const r2 = (n: number) => Math.round(n * 100) / 100;

function atrOf(bars: Bar[], i: number, period = 14): number | null {
  if (i < period) return null;
  let sum = 0;
  for (let j = i - period + 1; j <= i; j++) {
    const b = bars[j];
    const pc = bars[j - 1].close;
    sum += Math.max(b.high - b.low, Math.abs(b.high - pc), Math.abs(b.low - pc));
  }
  return sum / period;
}

/** Was this day circuit-locked? close moved ≥ band vs previous close. */
function isCircuitDay(bars: Bar[], i: number): boolean {
  if (i < 1) return false;
  const pc = bars[i - 1].close;
  if (!pc) return false;
  return Math.abs(bars[i].close - pc) / pc >= CIRCUIT_BAND_PCT - 0.001;
}

/** Net return % of one round trip after costs (buy at entry, sell at exit). */
export function netReturnPct(entry: number, exit: number, qty = 100): number {
  const e = entry * (1 + SLIPPAGE_PER_SIDE);
  const x = exit * (1 - SLIPPAGE_PER_SIDE);
  const buyFees = calcFees("buy", qty, e);
  const sellFees = calcFees("sell", qty, x);
  const cgtTax = Math.max(0, (x - e) * qty) * CGT_SHORT_TERM;
  const cost = e * qty + buyFees.total;
  const proceeds = x * qty - sellFees.total - cgtTax;
  return cost > 0 ? ((proceeds - cost) / cost) * 100 : 0;
}

type SetupOutcome = {
  setupType: string;
  outcome: "T1" | "T2" | "T3" | "stop" | "expired";
  reachedT1: boolean;
  reachedT2: boolean;
  reachedT3: boolean;
  daysHeld: number;
  netPct: number;
};

/** Build one setup exactly as the live planner would, at bar `i`. */
function setupAt(bars: Bar[], i: number): SetupOutcome | null {
  if (i < 60) return null;
  const slice = bars.slice(0, i + 1);
  const closes = slice.map((b) => b.close);
  const ltp = closes[closes.length - 1];
  if (!ltp) return null;

  const atrV = atrOf(bars, i);
  const sma50V = sma(closes, 50);
  const sma200V = closes.length >= 200 ? sma(closes, 200) : null;
  const ema20V = ema(closes, 20);
  const rsiV = rsi(closes, 14);
  const macdV = macd(closes);
  if (atrV === null || sma50V === null || ema20V === null || rsiV === null) return null;

  // Engines (same votes as the live planner).
  const trendBull = (sma50V !== null && ltp > sma50V) && (sma200V === null || ltp > sma200V);
  const trendBear = (sma50V !== null && ltp < sma50V) && (sma200V === null || ltp < sma200V);
  const macdBull = macdV ? macdV.hist > 0 : false;
  const macdBear = macdV ? macdV.hist < 0 : false;
  const rsiBull = rsiV >= 55 && rsiV <= 70;
  const rsiOversold = rsiV < 30;

  const bullVotes = [trendBull, macdBull, rsiBull].filter(Boolean).length;
  const bearVotes = [trendBear, macdBear, rsiV > 70].filter(Boolean).length;
  const side: "buy" | "sell" | null =
    bullVotes >= 2 && bearVotes === 0 ? "buy" : bearVotes >= 2 && bullVotes === 0 ? "sell" : null;

  const alignedSide: "buy" | "sell" | null = side ?? (bullVotes >= 2 ? "buy" : bearVotes >= 2 ? "sell" : null);
  if (!alignedSide || rsiOversold) return null; // oversold bounce is not this setup

  // Levels as the live planner computes them.
  const riskUnit = Math.max(atrV, ltp * 0.02);
  const lookback = slice.slice(-20);
  const support = Math.min(...lookback.map((b) => b.low));
  const resistance = Math.max(...lookback.map((b) => b.high));
  let entry = ltp;
  let stop = alignedSide === "buy" ? Math.min(ltp - 2 * riskUnit, support - atrV * 0.5) : Math.max(ltp + 2 * riskUnit, resistance + atrV * 0.5);
  let t1 = alignedSide === "buy" ? ltp + 2 * riskUnit : ltp - 2 * riskUnit;
  let t2 = alignedSide === "buy" ? ltp + 3 * riskUnit : ltp - 3 * riskUnit;
  let t3 = alignedSide === "buy" ? ltp + 4 * riskUnit : ltp - 4 * riskUnit;
  if (alignedSide === "buy") {
    t1 = Math.max(t1, resistance);
    t2 = Math.max(t2, t1 + riskUnit);
    t3 = Math.max(t3, t2 + riskUnit);
    const rr1 = (t1 - entry) / Math.max(entry - stop, 0.01);
    if (rr1 < GATE.minRewardRisk1) return null;
  } else {
    t1 = Math.min(t1, support);
    t2 = Math.min(t2, t1 - riskUnit);
    t3 = Math.min(t3, t2 - riskUnit);
    const rr1 = (entry - t1) / Math.max(stop - entry, 0.01);
    if (rr1 < GATE.minRewardRisk1) return null;
  }
  const stopDist = Math.abs(entry - stop);
  if (!stopDist || stopDist > GATE.maxStopAtrMultiple * atrV * 2) return null;

  // Walk forward: first touch of stop or target decides. A circuit-locked day
  // cannot be exited, so the position stays open through it (modelled risk).
  const maxDays = 60;
  let exitPrice: number | null = null;
  let outcome: SetupOutcome["outcome"] = "expired";
  let reachedT1 = false, reachedT2 = false, reachedT3 = false;
  let daysHeld = 0;
  for (let j = i + 1; j <= Math.min(i + maxDays, bars.length - 1); j++) {
    daysHeld = j - i;
    const b = bars[j];
    const locked = isCircuitDay(bars, j);
    const hit = (level: number) => (alignedSide === "buy" ? b.high >= level : b.low <= level);
    const hitStop = alignedSide === "buy" ? b.low <= stop : b.high >= stop;
    if (alignedSide === "buy") {
      if (hit(t3)) reachedT3 = true;
      if (hit(t2)) reachedT2 = true;
      if (hit(t1)) reachedT1 = true;
    } else {
      if (hit(t3)) reachedT3 = true;
      if (hit(t2)) reachedT2 = true;
      if (hit(t1)) reachedT1 = true;
    }
    if (hitStop && !locked) {
      exitPrice = stop;
      outcome = "stop";
      break;
    }
    if (reachedT3) {
      exitPrice = t3;
      outcome = "T3";
      break;
    }
    if (reachedT2 && !reachedT3 && j === i + maxDays) {
      exitPrice = t2;
      outcome = "T2";
      break;
    }
    if (reachedT1 && j === i + maxDays) {
      exitPrice = t1;
      outcome = "T1";
      break;
    }
    if (j === i + maxDays) {
      exitPrice = b.close;
      outcome = reachedT3 ? "T3" : reachedT2 ? "T2" : reachedT1 ? "T1" : "expired";
    }
  }
  if (exitPrice === null) return null;

  const netPct = alignedSide === "buy" ? netReturnPct(entry, exitPrice) : netReturnPct(entry, exitPrice) * -1;
  return {
    setupType: alignedSide === "buy" ? "trend-buy" : "trend-sell-reduce",
    outcome,
    reachedT1,
    reachedT2,
    reachedT3,
    daysHeld,
    netPct: r2(netPct),
  };
}

function stats(outcomes: SetupOutcome[]) {
  const n = outcomes.length;
  if (!n) return { winRate: null, expectancyPct: null, avgWinPct: null, avgLossPct: null, maxDD: null, avgDays: null };
  const wins = outcomes.filter((o) => o.netPct > 0);
  const losses = outcomes.filter((o) => o.netPct <= 0);
  const expectancy = outcomes.reduce((s, o) => s + o.netPct, 0) / n;
  // Max drawdown of the cumulative curve (% points, sequential trades).
  let peak = 0, cum = 0, maxDD = 0;
  for (const o of outcomes) {
    cum += o.netPct;
    peak = Math.max(peak, cum);
    maxDD = Math.min(maxDD, cum - peak);
  }
  return {
    winRate: r2((wins.length / n) * 100),
    expectancyPct: r2(expectancy),
    avgWinPct: wins.length ? r2(wins.reduce((s, o) => s + o.netPct, 0) / wins.length) : null,
    avgLossPct: losses.length ? r2(losses.reduce((s, o) => s + o.netPct, 0) / losses.length) : null,
    maxDD: r2(Math.abs(maxDD)),
    avgDays: r2(outcomes.reduce((s, o) => s + o.daysHeld, 0) / n),
  };
}

/**
 * Walk-forward evidence for today's setup type on this stock's real history.
 * Train window = first 60% of setups, test = last 40%. Only TEST numbers are
 * reported. Fewer than the minimum samples → nulls ("—", unvalidated).
 */
export function backtestSetup(candles: PlanInput["candles"], setupType: string): BacktestEvidence {
  const empty: BacktestEvidence = {
    setupType,
    samples: 0,
    winRate: null, expectancyPct: null, avgWinPct: null, avgLossPct: null,
    maxDrawdownPct: null, avgDaysHeld: null,
    reachRates: [
      { label: "T1", rate: null, samples: null },
      { label: "T2", rate: null, samples: null },
      { label: "T3", rate: null, samples: null },
    ],
    validated: false,
    note: "Not enough historical setups to validate this setup type.",
    split: null,
  };
  if (!candles || candles.length < 90) return empty;

  const all: SetupOutcome[] = [];
  for (let i = 60; i < candles.length; i++) {
    const o = setupAt(candles, i);
    if (o && o.setupType === setupType) all.push(o);
  }
  if (!all.length) return empty;

  const splitAt = Math.max(1, Math.floor(all.length * 0.6));
  const test = all.slice(splitAt);
  const s = stats(test);
  const validated = test.length >= GATE.minBacktestSamples && s.expectancyPct !== null && s.expectancyPct > 0;

  const reach = (key: "reachedT1" | "reachedT2" | "reachedT3", label: string) => ({
    label,
    rate: test.length >= GATE.minBacktestSamples ? r2((test.filter((o) => o[key]).length / test.length) * 100) : null,
    samples: test.length >= GATE.minBacktestSamples ? test.length : null,
  });

  return {
    setupType,
    samples: test.length,
    winRate: test.length >= GATE.minBacktestSamples ? s.winRate : null,
    expectancyPct: test.length >= GATE.minBacktestSamples ? s.expectancyPct : null,
    avgWinPct: test.length >= GATE.minBacktestSamples ? s.avgWinPct : null,
    avgLossPct: test.length >= GATE.minBacktestSamples ? s.avgLossPct : null,
    maxDrawdownPct: test.length >= GATE.minBacktestSamples ? s.maxDD : null,
    avgDaysHeld: test.length >= GATE.minBacktestSamples ? s.avgDays : null,
    reachRates: [reach("reachedT1", "T1"), reach("reachedT2", "T2"), reach("reachedT3", "T3")],
    validated,
    note: validated
      ? `Validated on ${test.length} out-of-sample setups (test window).`
      : test.length < GATE.minBacktestSamples
        ? `Only ${test.length} out-of-sample setups (need ≥${GATE.minBacktestSamples}). Shown as unvalidated.`
        : `Expectancy is not positive after costs on the test window.`,
    split: {
      trainDays: splitAt,
      testDays: test.length,
      trainEnd: candles[Math.min(candles.length - 1, Math.floor(candles.length * 0.6))]?.date ?? null,
      testStart: candles[Math.floor(candles.length * 0.6)]?.date ?? null,
    },
  };
}
