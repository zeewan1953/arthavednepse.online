// ARTHAVED NEPSE v2 setup scanner — shared types.

export type Bar = {
  date: string; // YYYY-MM-DD
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
  turnover?: number;
  trades?: number;
};

export type RegimeType = "BULL" | "NEUTRAL" | "BEAR";

export type Regime = {
  type: RegimeType;
  indexClose: number;
  sma50: number;
  sma200: number;
  sma50Slope: number; // change over 10 days
  breadth: number; // 0-100 % stocks above SMA50
};

export type IndicatorSnapshot = {
  ema10: number;
  ema21: number;
  sma50: number;
  sma200: number;
  sma50Slope10: number;
  sma200Slope20: number;
  atr14: number;
  atrPct: number;
  rsi14: number;
  volRatio: number; // today / SMA20 vol
  upDownVolRatio5: number; // 5-day up/down volume
  high20: number;
  high55: number;
  high252: number;
  low20: number;
  low55: number;
  low252: number;
  distFrom52wHighPct: number;
  rs20: number; // stock return - index return over 20d
  rs60: number;
  rs120: number;
  rsLineNewHigh60: boolean;
  rsPercentile: number; // 0-100 across universe
  atrRatio10_50: number;
  range7vs20: number;
  bbBandwidthPct: number; // percentile over 120d, 0-100
  baseLength: number;
  baseDepthPct: number;
  tightness: number; // close range last 5-10 / ATR
  resistanceTouches: number;
  closeLocationValue: number; // 0-1
  bodyWickRatio: number;
  recentCircuitUp: boolean;
  recentCircuitDown: boolean;
  gapRisk: boolean;
};

export type SetupName = "BASE_BREAKOUT" | "TREND_PULLBACK" | "VCP_NR7" | "SUPPORT_RETEST";

export type SetupDetection = {
  name: SetupName;
  detected: boolean;
  triggerPrice: number;
  invalidationPrice: number;
  quality: number; // 0-25-ish sub-score
  reasons: string[];
};

export type ScoreBreakdown = {
  trend: number; // 0-20
  rs: number; // 0-20
  setup: number; // 0-25
  volume: number; // 0-15
  rr: number; // 0-10
  liquidity: number; // 0-10
  penalties: number; // negative
  total: number; // 0-100
};

export type UniverseResult = {
  symbol: string;
  pass: boolean;
  reasons: string[];
};

export type ScanConfig = {
  MIN_TURNOVER: number;
  MIN_PRICE: number;
  MIN_HISTORY_DAYS: number;
  MIN_SCORE: number;
  MAX_PER_SECTOR: number;
  MAX_POSITIONS: number;
  MAX_POSITION_PCT: number;
  MAX_SECTOR_EXPOSURE_PCT: number;
  MAX_OPEN_RISK_PCT: number;
  RISK_PCT: number;
  RISK_PCT_NEUTRAL: number;
  MIN_STOP_PCT: number;
  MAX_STOP_PCT: number;
  STOP_ATR_MULT: number;
  TRAIL_ATR_MULT_2R: number;
  TRAIL_ATR_MULT_EXT: number;
  TIME_STOP_DAYS: number;
  TIME_STOP_MIN_R: number;
  T1_R: number;
  T2_R: number;
  PARTIAL_EXIT_PCT: number;
  SLIPPAGE_PCT: number;
  FEE_PCT: number;
  MIN_TRADES: number;
};

export const DEFAULT_CONFIG: ScanConfig = {
  MIN_TURNOVER: 500000,
  MIN_PRICE: 10,
  MIN_HISTORY_DAYS: 200,
  MIN_SCORE: 65,
  MAX_PER_SECTOR: 4,
  MAX_POSITIONS: 8,
  MAX_POSITION_PCT: 15,
  MAX_SECTOR_EXPOSURE_PCT: 30,
  MAX_OPEN_RISK_PCT: 5,
  RISK_PCT: 0.75,
  RISK_PCT_NEUTRAL: 0.375,
  MIN_STOP_PCT: 1,
  MAX_STOP_PCT: 8,
  STOP_ATR_MULT: 2.0,
  TRAIL_ATR_MULT_2R: 2.5,
  TRAIL_ATR_MULT_EXT: 1.8,
  TIME_STOP_DAYS: 10,
  TIME_STOP_MIN_R: 0.5,
  T1_R: 2,
  T2_R: 3.5,
  PARTIAL_EXIT_PCT: 45,
  SLIPPAGE_PCT: 0.2,
  FEE_PCT: 0.6,
  MIN_TRADES: 30,
};

export type RankedPick = {
  orderType?:"OPEN_ZONE"|"LIMIT"; entryLow?:number; entryHigh?:number; lastClose?:number; signalDate?:string; stage?:"CONFIRMED";
  symbol: string;
  sector: string;
  score: ScoreBreakdown;
  setup: SetupName;
  secondarySetups: SetupName[];
  triggerPrice: number;
  invalidationPrice: number;
  stopPrice: number;
  target1: number;
  target2: number;
  reasons: string[];
};