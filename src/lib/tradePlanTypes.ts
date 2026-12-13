// ─── Trade plan types (AI Analysis v2) ──────────────────────────────────────
// One structured plan per stock. Every number in this object is produced by
// deterministic code from real data. The LLM layer (when added) may only
// explain these fields; it must never invent a number.

import type { Signal } from "@/lib/signals";

export type Bias = "Buy" | "Sell-Reduce" | "Hold" | "Wait";
export type Grade = "A" | "B" | "C" | "WAIT";
export type RegimeName = "bull" | "bear" | "choppy" | "unknown";

export type EngineVote = {
  name: "trend" | "flow" | "momentum" | "fundamental";
  verdict: "bullish" | "bearish" | "neutral" | "unknown";
  note: string;
};

export type GateCheck = {
  name: string;
  pass: boolean;
  detail: string;
  /** e.g. "avg turnover Rs 2.4M ≥ Rs 1M" — the exact failed condition. */
};

export type TargetLevel = {
  label: "T1" | "T2" | "T3";
  price: number | null;
  gainPct: number | null; // vs entry (from the plan's reference entry)
  rr: number | null; // reward / risk to this target
  reachRate: number | null; // historical % of similar setups reaching it (null = —)
  reachSamples: number | null;
  expectedDays: [number, number] | null; // from backtest (median ± IQR)
  reason: string;
};

export type Scenario = {
  kind: "base" | "bull" | "bear";
  trigger: string;
  meaning: string;
  action: string;
};

export type LiquidityInfo = {
  avgTurnoverRs: number | null; // 20-day average turnover
  avgVolume: number | null; // 20-day average shares
  circuitLockedDays20: number; // days at upper/lower circuit in last 20
  thin: boolean;
  exitDaysFor: (shares: number) => number | null;
};

export type TradePlan = {
  version: string;
  symbol: string;
  securityName: string;
  generatedAt: number;
  /** "OK" = full plan below · "WAIT" = quality gate failed · "NO_DATA" */
  status: "OK" | "WAIT" | "NO_DATA";
  bias: Bias;
  /** Bias per horizon: short (swing), long. */
  horizons: { short: Bias; long: Bias };
  grade: Grade;
  /** Confidence comes from backtest only. null = "—" (unvalidated). */
  confidence: number | null;
  confidenceNote: string;
  dataCompleteness: number | null; // 0–100
  dataCompletenessNote: string;
  regime: RegimeName;
  regimeNote: string;
  sector: string | null;
  engines: EngineVote[];
  enginesAgreeing: number; // engines pointing the same way as the bias
  gates: GateCheck[];
  failedGates: string[];
  mustChange: string[]; // what must change to become a setup (WAIT case)
  // ── Levels (all null in WAIT/NO_DATA unless a reference level is honest) ──
  ltp: number | null;
  entryZone: [number, number] | null;
  entryAggressive: number | null; // breakout trigger price
  entryAggressiveCond: string | null;
  entryConservative: number | null; // pullback price
  entryConservativeCond: string | null;
  stopLoss: number | null;
  stopReason: string | null;
  trailingRule: string | null;
  targets: TargetLevel[];
  partialPlan: string[];
  exitConditions: string[];
  // ── Backtest evidence ──
  backtest: BacktestEvidence;
  // ── Factors ──
  bullishFactors: string[];
  bearishFactors: string[];
  risks: string[];
  keyLevels: Array<{ label: string; price: number | null; note: string }>;
  events: string[];
  // ── Next actions ──
  watchTomorrow: string[];
  alertLevels: Array<{ side: "above" | "below"; price: number; label: string }>;
  recheckWhen: string;
  invalidWhen: string;
  // ── Holding view (paper portfolio cost basis, when known) ──
  holding: HoldingView | null;
  // ── Raw signal kept for the template explainer ──
  signal: Signal | null;
  riskReward1: number | null;
  liquidity: LiquidityInfo;
};

export type BacktestEvidence = {
  setupType: string;
  samples: number;
  /** null when samples < minimum → shown as "—" and "unvalidated". */
  winRate: number | null;
  expectancyPct: number | null; // net % per trade after costs
  avgWinPct: number | null;
  avgLossPct: number | null;
  maxDrawdownPct: number | null;
  avgDaysHeld: number | null;
  reachRates: Array<{ label: string; rate: number | null; samples: number | null }>;
  validated: boolean;
  note: string;
  /** Train/test split used (out-of-sample). */
  split: { trainDays: number; testDays: number; trainEnd: string | null; testStart: string | null } | null;
};

export type HoldingView = {
  qty: number;
  avgCost: number;
  pnlPct: number | null;
  view: "hold" | "add" | "reduce" | "exit";
  note: string;
};

export type PlanInput = {
  symbol: string;
  securityName: string;
  ltp: number;
  prevClose: number | null;
  candles: Array<{
    date: string;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
    turnover?: number | null;
  }>;
  sector: string | null;
  day52High: number | null;
  day52Low: number | null;
  /** Circuit days and distortion flags come from real rows only. */
  circuitLockedToday: boolean;
  recentCircuitStreak: number; // consecutive circuit days ending today
  bookClosureSoon: string | null; // e.g. "Book closure in 3 days" or null
  fundamental: {
    eps: number | null;
    pe: number | null;
    roe: number | null;
    bonusPct: number | null;
    rightPct: number | null;
  } | null;
  indexCandles: Array<{ close: number }> | null; // for regime (SMA50/SMA200)
  holding: { qty: number; avgCost: number } | null;
};
