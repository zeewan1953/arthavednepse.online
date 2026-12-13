// ─── Verified NEPSE config for the AI Analysis v2 trade planner ─────────────
// One place for every market rule. Values come from existing project code
// (src/lib/demo/fees.ts) and the NEPSE rule set already used by the app.
// Change a value here and the whole planner (entry, stop, targets, sizing,
// backtest costs) follows. No other file hard-codes a market rule.

/** Trading calendar: NEPSE trades Monday–Friday (Mon=1 … Fri=5) since
 *  6 Apr 2026. Verified in src/lib/level-trading/marketRules.ts. */
export const NEPSE_TRADING_WEEKDAYS = [1, 2, 3, 4, 5] as const;

/** Daily circuit band: ±15% of previous close (since 20 Apr 2026).
 *  One verified source: src/lib/level-trading/marketRules.ts. */
export const CIRCUIT_BAND_PCT = 0.15;

/** Broker commission bands from src/lib/demo/fees.ts (assumption, see note). */
export const BROKER_COMM_HIGH = 0.0015; // trade value > Rs 500,000
export const BROKER_COMM_LOW = 0.003; // otherwise, min Rs 50
export const BROKER_COMM_MIN = 50;
export const BROKER_COMM_THRESHOLD = 500_000;

/** SEBON fee 0.015% of trade value; DP fee Rs 25 per trade (demo/fees.ts). */
export const SEBON_FEE_RATE = 0.00015;
export const DP_FEE = 25;

/** Capital gains tax on share sales (resident individual, since 22 Sep 2026):
 *  5% for a holding of 365 days or less, 3.75% above 365 days. */
export const CGT_SHORT_TERM = 0.05;
export const CGT_LONG_TERM = 0.0375;

/** Slippage assumption per side for backtest fills (assumption). */
export const SLIPPAGE_PER_SIDE = 0.0015; // 0.15%

/** Minimum lot: 10 shares, whole shares only (src/lib/demo/fees.ts). */
export const MIN_LOT = 10;
export const LOT_STEP = 1;

/** Versioned config — every issued plan stamps this version. */
export const TRADE_PLAN_CONFIG_VERSION = "v2.1";

/** Gate thresholds (assumptions to confirm with the owner). */
export const GATE = {
  minCandles: 60, // full plan needs 60 real daily bars
  minAvgTurnoverRs: 1_000_000, // avg daily turnover over last 20 means: Rs 1M
  minAvgVolume: 2_000, // avg daily shares over last 20 means
  minEnginesAgree: 3, // trend + flow + momentum (of 4 engines)
  minRewardRisk1: 1.5, // reward to first target / risk, per unit
  maxStopAtrMultiple: 2.5, // stop distance must not exceed 2.5 × ATR
  minBacktestSamples: 30, // expectancy needs ≥30 historical setups
  maxExitDays: 5, // position must be exit-able within 5 days at avg volume
  exitVolumeShare: 0.1, // assumed max share of daily volume on exit (10%)
} as const;

/** Grade size factor: A = full, B = 75%, C = 50% (reduced size suggestion). */
export const GRADE_SIZE_FACTOR: Record<"A" | "B" | "C", number> = {
  A: 1,
  B: 0.75,
  C: 0.5,
};

/** Regime stricter rule: in bear/choppy regime A needs this many samples. */
export const REGIME_BEAR_MIN_SAMPLES_A = 60;
