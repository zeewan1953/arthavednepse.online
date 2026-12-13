// ─── Probability / Forecast types ───────────────────────────────────────────
// The frontend contract. A percentage appears here ONLY when the engine's
// calibration is validated out-of-sample; otherwise probability_pct is null
// and the UI shows "PROBABILITY NOT VALIDATED".

import type { RegimeLabel } from "./engine";

export type Category =
  | "HIGH_POTENTIAL"
  | "MODERATE_POTENTIAL"
  | "EARLY_SETUP"
  | "LOW_POTENTIAL"
  | "NOT_ENOUGH_DATA";

export type Direction = "likely_upside" | "possible_upside" | "neutral" | "likely_downside";

export type IndicatorSnapshot = {
  sma20: number | null; sma50: number | null; sma200: number | null;
  ema12: number | null; ema26: number | null;
  rsi14: number | null; macdHist: number | null; adx14: number | null;
  atr14: number | null; atrPct: number | null;
  vol5vs20: number | null; obvSlope20: number | null; upDayShare20: number | null;
  distToHigh20Pct: number | null; rangeCompression: number | null;
  prevBreakout: "success" | "failure" | "none" | null;
  relStrength63: number | null; sectorRel63: number | null;
  gapDays60: number; limitLocks60: number;
  components: Record<string, number | null>;
  coverage: number;
};

export type ProbabilityForecast = {
  symbol: string;
  name: string;
  sector: string | null;
  lastPrice: number | null;
  lastDate: string | null;
  forecastDate: string; // the last completed session that produced this forecast
  nextSessionDate: string | null; // next real trading session (1 session ahead)
  horizons: Record<string, { targetDate: string | null; probabilityPct: number | null; direction: Direction }>;
  primaryHorizon: number;
  score: number | null;
  probabilityPct: number | null; // null unless validated
  probabilityStatus: "validated" | "not_validated" | "not_enough_data";
  category: Category;
  categoryLabel: string;
  direction: Direction;
  directionLabel: string;
  dataConfidence: "HIGH" | "MEDIUM" | "LOW";
  bars: number;
  completenessPct: number;
  indexRegime: RegimeLabel;
  expectedSetup: string;
  support: number | null;
  resistance: number | null;
  entryZone: { low: number; high: number } | null;
  invalidation: number | null;
  mainRisk: string;
  reasons: string[];
  risks: string[];
  why: {
    selected: string;
    positives: string[];
    risks: string[];
    volume: string;
    breakout: string;
    unconfirmed: string[];
    wrongWhen: string[];
    weakBelow: number | null;
  };
  indicators: IndicatorSnapshot;
  calibration: {
    validated: boolean;
    calibrationEvents: number;
    testEvents: number;
    calibrationFrom: string | null;
    calibrationTo: string | null;
    testFrom: string | null;
    testTo: string | null;
    brierTest: number | null;
    directionalAccuracyTestPct: number | null;
    falsePositiveRateTestPct: number | null;
    baseRateTestPct: number | null;
  } | null;
  // Level Trading state, fetched read-only from the existing engine.
  levelTradingStatus: "BUY CONFIRMED" | "WATCH" | "WAIT" | "BLOCKED" | "NOT_ENOUGH_DATA" | "UNKNOWN";
  updatedAt: string;
};

export type ProbabilityOverview = {
  /** null when no scan exists yet */
  generatedAt: number | null;
  asOfDate: string | null;
  nextSessionDate: string | null;
  regime: RegimeLabel;
  regimeNote: string;
  scanned: number;
  analysed: number;
  notEnoughData: number;
  counts: { high: number; moderate: number; early: number; low: number; notEnough: number };
  calibration: ProbabilityForecast["calibration"];
  forecasts: ProbabilityForecast[];
  note: string;
};
