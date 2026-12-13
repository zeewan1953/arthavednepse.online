// ─── Level Trading strategy config (versioned) ──────────────────────────────
// "Regime-Gated Trend Leaders" — long only. Every threshold lives here. Any
// change to a number below means a NEW strategy version and a new backtest.
// A pick stores its strategy_version, so old picks stay auditable.

export const STRATEGY_NAME = "Regime-Gated Trend Leaders";
// lt-1.2.0 (Prompt 1.10): adds the Stage-2 CONFIRMED gate (DMA/TMA cross +
// Supertrend 10/1.4 + OBV). Stage 1 EARLY signals, lifecycle, trailing and
// tracking from 1.8 are unchanged; the R1–R6/R8 core pick is still required.
export const STRATEGY_VERSION = "lt-1.2.0";

export type StrategyConfig = {
  version: string;
  regime: { smaFast: number; smaSlow: number; slopeLookback: number };
  universe: {
    /** Minimum real sessions kept for analysis: about one month. */
    minHistoryDays: number;
    /** Depth the engine prefers. Below it the 200-day rules cannot pass. */
    preferredHistoryDays: number;
    maxGapPct: number;
    minAvgTurnoverRs: number;
    minAvgVolume: number;
    maxLimitLockDays: number;
    maxExitDays: number;
    exitVolumeShare: number;
    /** Reference position value used for the exit-days check (Rs). */
    defaultPositionRs: number;
  };
  leader: {
    smaFast: number;
    smaSlow: number;
    slopeLookback: number;
    returnShortDays: number;
    returnLongDays: number;
    sectorTopShare: number;
    maxDistanceFrom52wHighPct: number;
  };
  entry: {
    pullbackLookbackDays: number;
    pullbackVolumeFactor: number;
    contractionWindowDays: number;
    contractionRatio: number;
    breakoutVolumeFactor: number;
    breakoutLookbackDays: number;
    noChaseAtr: number;
    zoneWidthAtr: number;
    zoneValidityDays: number;
  };
  confirm: {
    minGroupsPositive: number;
    volumeFactor: number;
    peVsSectorMax: number;
    requirePositiveEps: boolean;
    eventLookaheadDays: number;
  };
  risk: {
    swingLookbackDays: number;
    stopAtrMultiple: number;
    gapBufferAtr: number;
    riskPerTradePct: number;
    maxOpenPositions: number;
    maxPerSector: number;
    minRewardRiskT1: number;
    maxStopPct: number;
  };
  exits: {
    minHoldTradingDays: number;
    targetHoldDays: [number, number];
    timeStopDays: number;
    t1R: number;
    t2R: number;
    trailLookbackDays: number;
  };
  abstain: { minBacktestSamples: number };
  status: { verifiedNeedsForwardTrades: number; verifiedNeedsHitRatePct: number };
  /**
   * Prompt 1.10 §A — Stage 2 (CONFIRMED) needs ALL three conditions; two of
   * three with the R4 trigger present is WATCH. Stage 1 EARLY is the existing
   * R1–R6/R8 core pick (unchanged).
   */
  confirmStage: {
    /** DMA/TMA period and displacement (existing definitions, kept exact). */
    dmaPeriod: number;
    dmaDisplacement: number;
    /** Cross must be within the last K trading days (default 3, tunable 1–5). */
    crossWindowDays: number;
    /** Supertrend: keep EXACTLY ATR period 10, multiplier 1.4. */
    supertrendAtrPeriod: number;
    supertrendMultiplier: number;
    /** OBV confirmation: rising, above its average OR breaking its 10-day high. */
    obvAvgPeriod: number;
    obvHighLookback: number;
    /** Days used to look for a bearish OBV divergence veto. */
    obvDivergenceLookback: number;
  };
};

export const STRATEGY_CONFIG: StrategyConfig = {
  version: STRATEGY_VERSION,
  regime: { smaFast: 50, smaSlow: 200, slopeLookback: 20 },
  universe: {
    // A stock is analysed once it has about one month of real bars. Longer
    // history is always preferred and always loaded when it exists.
    minHistoryDays: 21,
    preferredHistoryDays: 252,
    maxGapPct: 8,
    minAvgTurnoverRs: 500_000,
    minAvgVolume: 1_000,
    maxLimitLockDays: 3,
    maxExitDays: 5,
    exitVolumeShare: 0.1,
    defaultPositionRs: 200_000,
  },
  leader: {
    smaFast: 50,
    smaSlow: 200,
    slopeLookback: 20,
    returnShortDays: 63,
    returnLongDays: 126,
    sectorTopShare: 0.75,
    maxDistanceFrom52wHighPct: 25,
  },
  entry: {
    pullbackLookbackDays: 6,
    pullbackVolumeFactor: 1.2,
    contractionWindowDays: 10,
    contractionRatio: 0.65,
    breakoutVolumeFactor: 1.5,
    breakoutLookbackDays: 20,
    noChaseAtr: 1.5,
    zoneWidthAtr: 0.6,
    zoneValidityDays: 3,
  },
  confirm: {
    minGroupsPositive: 4,
    volumeFactor: 1.2,
    peVsSectorMax: 1.2,
    requirePositiveEps: true,
    eventLookaheadDays: 25,
  },
  risk: {
    swingLookbackDays: 10,
    stopAtrMultiple: 2,
    gapBufferAtr: 0.25,
    riskPerTradePct: 0.75,
    maxOpenPositions: 4,
    maxPerSector: 2,
    minRewardRiskT1: 1.5,
    maxStopPct: 12,
  },
  exits: {
    minHoldTradingDays: 5,
    targetHoldDays: [7, 20],
    timeStopDays: 20,
    t1R: 1.5,
    t2R: 2.5,
    trailLookbackDays: 10,
  },
  abstain: { minBacktestSamples: 30 },
  status: { verifiedNeedsForwardTrades: 30, verifiedNeedsHitRatePct: 55 },
  confirmStage: {
    dmaPeriod: 20,
    dmaDisplacement: 5,
    crossWindowDays: 3,
    supertrendAtrPeriod: 10,
    supertrendMultiplier: 1.4,
    obvAvgPeriod: 20,
    obvHighLookback: 10,
    obvDivergenceLookback: 20,
  },
};

export const COST_CONFIG = {
  slippagePerSidePct: 0.15,
  institution: false,
} as const;

export const DISCLAIMER_NE =
  "यो विश्लेषण मात्र हो, लगानी सल्लाह होइन। लक्ष्य भनेको विगतको आधारमा पुगेको तह हो, ग्यारेन्टी होइन।";
