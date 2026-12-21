// ─── Breakout0 config (Prompt 1.10 §B — its OWN config, versioned) ─────────
// B1–B8 from 1.9 are kept (they live in the Level Trading engine scan that
// Breakout0 presents). This config owns only the NEW deterministic modules:
// B-FIB, B-PIVOT, confluence, volume, structure breaks (both directions) and
// the false-breakout filter. Nothing here silently changes an LT threshold.

export const BREAKOUT0_VERSION = "bo-1.10.0";

export type Breakout0Config = {
  version: string;
  /** Fixed swing-detection: a pivot high/low needs `confirmBars` bars on each side. */
  swing: { window: number; confirmBars: number; lookbackBars: number };
  /** B1–B8 base levels are already in the engine scan; this is the base window. */
  base: { lookbackBars: number; minBaseBars: number };
  fib: {
    retracements: number[]; // [0.382, 0.5, 0.618]
    goldenPocket: [number, number]; // [0.618, 0.65]
    lastSupport: number; // 0.786
    extensions: number[]; // [1.272, 1.618] → T1 / T2
    holdQualityMin: number; // 0.382 (retest hold zone 0.382–0.618)
    holdQualityMax: number;
  };
  pivot: {
    /** CPR width percentile at/below this = "narrow" (expansion potential). */
    narrowCprPercentile: number;
    /** History used for the CPR percentile. */
    cprLookbackWeeks: number;
    /** Breakout clears weekly R1/R2 on volume → higher quality. */
    strengthLevels: Array<"R1" | "R2">;
  };
  confluence: {
    /** Levels from different families within this × ATR count as one zone. */
    toleranceAtr: number;
    /** More independent families in a zone = higher quality score. */
    minFamiliesForZone: number;
  };
  volume: {
    /** Breakout volume ≥ this × 20-day average (by liquidity bucket below). */
    breakoutMultiple: Record<"low" | "mid" | "high", number>;
    /** Liquidity buckets by 20-day average turnover (Rs). Calibrate, do not guess. */
    bucketTurnoverRs: { lowMax: number; midMax: number };
    dryUpRatio: number; // base/retest avg volume ≤ this × 20-day average
    heavyReversalVolumeMultiple: number; // a huge-volume down bar vetoes quality
  };
  filter: {
    /** Close beyond the pivot by at least this × ATR (not just intraday). */
    closeBufferAtr: number;
    /** Close in the upper part of the day's range (position ≥ this). */
    closePositionMin: number;
    /** Not extended beyond ~this × ATR from the pivot (else wait for retest). */
    maxExtensionAtr: number;
    /** Overhead confluence within this × ATR downgrades (soft) the breakout. */
    overheadConfluenceAtr: number;
    /** Market breadth collapsing below this advance share fails the hard gate. */
    breadthCollapseAdvanceShare: number;
    /** False-break history shrinks toward the sector mean with this strength. */
    falseBreakShrinkage: number; // pseudo-count
    /** Later failure window: close back below the pivot within N trading days. */
    failureWindowDays: number;
    /** Upper-limit-locked close = unfillable (marked, not a clean pass). */
    markUpperLimitLock: boolean;
  };
  structure: {
    /** Bullish breakout: close above the previous swing high / N-day high. */
    breakoutLookbackBars: number;
    /** Bearish breakdown: close below the previous swing low / old low. */
    breakdownLookbackBars: number;
    /** Distribution flag: break of a major prior range low. */
    rangeLowLookbackBars: number;
  };
};

export const BREAKOUT0_CONFIG: Breakout0Config = {
  version: BREAKOUT0_VERSION,
  swing: { window: 5, confirmBars: 2, lookbackBars: 120 },
  base: { lookbackBars: 20, minBaseBars: 5 },
  fib: {
    retracements: [0.382, 0.5, 0.618],
    goldenPocket: [0.618, 0.65],
    lastSupport: 0.786,
    extensions: [1.272, 1.618],
    holdQualityMin: 0.382,
    holdQualityMax: 0.618,
  },
  pivot: {
    narrowCprPercentile: 25,
    cprLookbackWeeks: 52,
    strengthLevels: ["R1", "R2"],
  },
  confluence: { toleranceAtr: 0.5, minFamiliesForZone: 2 },
  volume: {
    breakoutMultiple: { low: 1.5, mid: 1.5, high: 1.8 },
    bucketTurnoverRs: { lowMax: 1_000_000, midMax: 5_000_000 },
    dryUpRatio: 0.8,
    heavyReversalVolumeMultiple: 2.5,
  },
  filter: {
    closeBufferAtr: 0.1,
    closePositionMin: 0.6,
    maxExtensionAtr: 1.0,
    overheadConfluenceAtr: 1.25,
    breadthCollapseAdvanceShare: 0.3,
    falseBreakShrinkage: 10,
    failureWindowDays: 3,
    markUpperLimitLock: true,
  },
  structure: { breakoutLookbackBars: 20, breakdownLookbackBars: 20, rangeLowLookbackBars: 120 },
};
