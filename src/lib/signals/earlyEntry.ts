// AXION V2 — Early Entry Intelligence (pure functions, no I/O, no DB, no network).
//
// Three-stage pre-breakout model:
//   Stage 1  PRE-BREAKOUT WATCH / EARLY BUY SETUP  (structure forming, no position)
//   Stage 2  EARLY BUY CANDIDATE                    (early entry, small risk-controlled size)
//   Stage 3  CONFIRMED BUY                          (actual breakout + volume + strength + RS + regime)
//            -> if price is already overextended: MISSED ENTRY — DO NOT CHASE
//
// Every state carries an invalidation level, pre-computed stop / targets / R:R,
// overextension diagnostics and false-signal blockers. Stale data blocks entries.
// All decisions on bar i only use bars 0..i (no look-ahead).

export type EarlyBar = {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  turnover?: number;
};

export type EarlyTimeframe = "1D" | "1H";

export type MarketRegime = "BULL" | "NEUTRAL" | "BEAR";

export type EarlyEntryState =
  | "NO_SETUP"
  | "PRE_BREAKOUT_WATCH"
  | "EARLY_BUY_SETUP"
  | "EARLY_BUY_CANDIDATE"
  | "CONFIRMED_BUY"
  | "MISSED_ENTRY_DO_NOT_CHASE"
  | "INVALIDATED"
  | "STALE_DATA";

export const EARLY_STATE_LABEL: Record<EarlyEntryState, string> = {
  NO_SETUP: "NO SETUP",
  PRE_BREAKOUT_WATCH: "PRE-BREAKOUT WATCH",
  EARLY_BUY_SETUP: "EARLY BUY SETUP",
  EARLY_BUY_CANDIDATE: "EARLY BUY CANDIDATE",
  CONFIRMED_BUY: "CONFIRMED BUY",
  MISSED_ENTRY_DO_NOT_CHASE: "MISSED ENTRY — DO NOT CHASE",
  INVALIDATED: "INVALIDATED",
  STALE_DATA: "STALE DATA",
};

export const EARLY_STATE_SHORT: Record<EarlyEntryState, string> = {
  NO_SETUP: "—",
  PRE_BREAKOUT_WATCH: "WATCH",
  EARLY_BUY_SETUP: "SETUP",
  EARLY_BUY_CANDIDATE: "EARLY",
  CONFIRMED_BUY: "CONFIRMED",
  MISSED_ENTRY_DO_NOT_CHASE: "MISSED",
  INVALIDATED: "INVALID",
  STALE_DATA: "STALE",
};

export type EarlyOverextConfig = {
  distEma10Pct: number;
  distEma21Pct: number;
  distSma50Pct: number;
  extensionAtr: number;
  breakoutCandleAtr: number;
  breakoutCandlePct: number;
  distFromResistancePct: number;
  minRRAtCurrent: number;
};

export type EarlyEntryConfig = {
  timeframe: EarlyTimeframe;
  minBars: number;
  resistanceLookback: number;
  shortResistanceLookback: number;
  pivotLeft: number;
  pivotRight: number;
  nearResistancePct: number; // fraction, e.g. 0.025
  nearResistanceAtrMult: number;
  volRatioRise: number;
  volExpansionMild: number;
  volExpansionStrong: number;
  turnoverExpansion: number;
  liquidityFloor: number;
  minRR: number;
  minStopPct: number;
  maxStopPct: number;
  atrStopBuffer: number;
  atrCompressionRatio: number;
  bbCompressionRatio: number;
  candidateMinScore: number;
  setupMinScore: number;
  watchMinScore: number;
  missedWindowBars: number;
  missedDistancePct: number;
  staleAfterDays: number;
  overext: EarlyOverextConfig;
  riskPct: {
    watch: number;
    setup: number;
    candidate: number;
    confirmed: number;
    addOn: number;
  };
};

export const DEFAULT_DAILY_EARLY_CONFIG: EarlyEntryConfig = {
  timeframe: "1D",
  minBars: 60,
  resistanceLookback: 55,
  shortResistanceLookback: 20,
  pivotLeft: 2,
  pivotRight: 2,
  nearResistancePct: 0.025,
  nearResistanceAtrMult: 1.5,
  volRatioRise: 1.15,
  volExpansionMild: 1.2,
  volExpansionStrong: 1.5,
  turnoverExpansion: 1.2,
  liquidityFloor: 1_000_000,
  minRR: 2.0,
  minStopPct: 0.8,
  maxStopPct: 8.0,
  atrStopBuffer: 0.25,
  atrCompressionRatio: 0.9,
  bbCompressionRatio: 0.85,
  candidateMinScore: 70,
  setupMinScore: 65,
  watchMinScore: 45,
  missedWindowBars: 5,
  missedDistancePct: 3.0,
  staleAfterDays: 3,
  overext: {
    distEma10Pct: 6.0,
    distEma21Pct: 9.0,
    distSma50Pct: 20.0,
    extensionAtr: 5.5,
    breakoutCandleAtr: 3.0,
    breakoutCandlePct: 8.0,
    distFromResistancePct: 5.0,
    minRRAtCurrent: 2.0,
  },
  riskPct: { watch: 0, setup: 0, candidate: 0.5, confirmed: 1.0, addOn: 0.5 },
};

export const DEFAULT_HOURLY_EARLY_CONFIG: EarlyEntryConfig = {
  ...DEFAULT_DAILY_EARLY_CONFIG,
  timeframe: "1H",
  minBars: 24,
  resistanceLookback: 30,
  shortResistanceLookback: 12,
  nearResistancePct: 0.02,
  minStopPct: 0.6,
  maxStopPct: 5.0,
  staleAfterDays: 2,
  riskPct: { watch: 0, setup: 0, candidate: 0.5, confirmed: 1.0, addOn: 0.5 },
};

// ---------- small numeric helpers ----------

function finite(x: number): boolean {
  return typeof x === "number" && Number.isFinite(x);
}

function smaArr(values: number[], period: number): number[] {
  const out: number[] = new Array(values.length).fill(NaN);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

function emaArr(values: number[], period: number): number[] {
  const out: number[] = new Array(values.length).fill(NaN);
  if (values.length < period) return out;
  let sum = 0;
  for (let i = 0; i < period; i++) sum += values[i];
  let prev = sum / period;
  out[period - 1] = prev;
  const k = 2 / (period + 1);
  for (let i = period; i < values.length; i++) {
    prev = values[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

function atrArr(bars: EarlyBar[], period: number): number[] {
  const n = bars.length;
  const out: number[] = new Array(n).fill(NaN);
  if (!n) return out;
  const tr: number[] = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    const b = bars[i];
    if (i === 0) tr[i] = b.high - b.low;
    else {
      const pc = bars[i - 1].close;
      tr[i] = Math.max(b.high - b.low, Math.abs(b.high - pc), Math.abs(b.low - pc));
    }
  }
  let sum = 0;
  for (let i = 0; i < n; i++) {
    sum += tr[i];
    if (i >= period) sum -= tr[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

function rsiArr(closes: number[], period = 14): number[] {
  const out: number[] = new Array(closes.length).fill(NaN);
  if (closes.length < period + 1) return out;
  let gain = 0, loss = 0;
  for (let i = 1; i <= period; i++) {
    const d = closes[i] - closes[i - 1];
    if (d > 0) gain += d; else loss += -d;
  }
  let avgGain = gain / period, avgLoss = loss / period;
  out[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  for (let i = period + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    const g = d > 0 ? d : 0;
    const l = d < 0 ? -d : 0;
    avgGain = (avgGain * (period - 1) + g) / period;
    avgLoss = (avgLoss * (period - 1) + l) / period;
    out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}

function isPivotHigh(bars: EarlyBar[], idx: number, left: number, right: number): boolean {
  if (idx - left < 0 || idx + right >= bars.length) return false;
  const h = bars[idx].high;
  for (let j = idx - left; j < idx; j++) if (bars[j].high > h) return false;
  for (let j = idx + 1; j <= idx + right; j++) if (bars[j].high >= h) return false;
  return true;
}

function isPivotLow(bars: EarlyBar[], idx: number, left: number, right: number): boolean {
  if (idx - left < 0 || idx + right >= bars.length) return false;
  const l = bars[idx].low;
  for (let j = idx - left; j < idx; j++) if (bars[j].low < l) return false;
  for (let j = idx + 1; j <= idx + right; j++) if (bars[j].low <= l) return false;
  return true;
}

function maxHigh(bars: EarlyBar[], from: number, to: number): number {
  if (from > to || to < 0) return NaN;
  const s = Math.max(0, from);
  let m = -Infinity;
  for (let i = s; i <= to; i++) if (bars[i].high > m) m = bars[i].high;
  return m === -Infinity ? NaN : m;
}

function minLow(bars: EarlyBar[], from: number, to: number): number {
  if (from > to || to < 0) return NaN;
  const s = Math.max(0, from);
  let m = Infinity;
  for (let i = s; i <= to; i++) if (bars[i].low < m) m = bars[i].low;
  return m === Infinity ? NaN : m;
}

// ---------- demand zone / bullish order block ----------

export type DemandZone = {
  low: number;
  high: number;
  index: number;
  impulseIndex: number;
};

export function findDemandZone(bars: EarlyBar[], i: number, lookback = 15): DemandZone | null {
  for (let j = i - 1; j >= Math.max(0, i - lookback); j--) {
    const b = bars[j];
    if (!(b.close < b.open)) continue;
    let impulse = -1;
    for (let k = j + 1; k <= i; k++) {
      if (bars[k].close > b.high) { impulse = k; break; }
    }
    if (impulse < 0) continue;
    let broken = false;
    for (let k = j + 1; k <= i; k++) {
      if (bars[k].close < b.low) { broken = true; break; }
    }
    if (broken) continue;
    return { low: b.low, high: b.high, index: j, impulseIndex: impulse };
  }
  return null;
}

// ---------- index context (regime + relative strength) ----------

type IndexContext = {
  dates: string[];
  closes: number[];
  regimes: MarketRegime[];
};

function buildIndexContext(indexBars: EarlyBar[]): IndexContext {
  const dates = indexBars.map((b) => b.date);
  const closes = indexBars.map((b) => b.close);
  const sma50 = smaArr(closes, 50);
  const sma200 = smaArr(closes, 200);
  const regimes: MarketRegime[] = new Array(closes.length).fill("NEUTRAL");
  for (let i = 0; i < closes.length; i++) {
    const c = closes[i];
    const s50 = sma50[i];
    if (!finite(s50)) { regimes[i] = "NEUTRAL"; continue; }
    let slope = 0;
    if (i >= 60 && finite(sma50[i - 10])) slope = s50 - sma50[i - 10];
    else if (i >= 1 && finite(sma50[i - 1])) slope = s50 - sma50[i - 1];
    const s200 = sma200[i];
    // Regime: a modestly declining index is still treated as non-bear (so a
    // stock with positive relative strength can qualify); only a clearly
    // falling index (steep negative slope) is BEAR.
    const slopeThreshold = finite(s50) && s50 > 0 ? s50 * 0.005 : 0.5;
    if (slope > -slopeThreshold) regimes[i] = "BULL";
    else if (slope < -slopeThreshold * 3 || (finite(s200) && c < s200 * 0.985)) regimes[i] = "BEAR";
    else regimes[i] = "NEUTRAL";
  }
  return { dates, closes, regimes };
}

function lastIndexAtOrBefore(ctx: IndexContext, date: string): number {
  // binary search for the last index with dates[idx] <= date
  let lo = 0, hi = ctx.dates.length - 1, ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (ctx.dates[mid] <= date) { ans = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return ans;
}

// ---------- pre-computed series ----------

type FeatureSeries = {
  n: number;
  ema10: number[];
  ema21: number[];
  sma50: number[];
  sma200: number[];
  atr14: number[];
  atr10: number[];
  atr50: number[];
  rsi14: number[];
  volAvg20: number[];
  volAvg3: number[];
  volAvg10: number[];
  turnoverAvg20: number[];
  cmf20: number[];
  obv: number[];
  bbWidth: number[];
  bbWidthAvg20: number[];
  upDownVol5: number[];
};

function buildFeatures(bars: EarlyBar[], cfg: EarlyEntryConfig): FeatureSeries {
  const n = bars.length;
  const closes = bars.map((b) => b.close);
  const volumes = bars.map((b) => b.volume);
  const ema10 = emaArr(closes, 10);
  const ema21 = emaArr(closes, 21);
  const sma50 = smaArr(closes, 50);
  const sma200 = smaArr(closes, 200);
  const atr14 = atrArr(bars, 14);
  const atr10 = atrArr(bars, 10);
  const atr50 = atrArr(bars, 50);
  const rsi14 = rsiArr(closes, 14);
  const volAvg20 = smaArr(volumes.map((v) => (v > 0 ? v : 0)), 20);
  const volAvg3 = smaArr(volumes, 3);
  const volAvg10 = smaArr(volumes, 10);
  const turnovers = bars.map((b) => b.turnover ?? b.close * b.volume);
  const turnoverAvg20 = smaArr(turnovers, 20);

  // Chaikin Money Flow (20)
  const cmf20: number[] = new Array(n).fill(0);
  const mfv: number[] = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    const b = bars[i];
    const range = b.high - b.low;
    const m = range > 0 ? ((b.close - b.low) - (b.high - b.close)) / range : 0;
    mfv[i] = m * b.volume;
  }
  let mfvSum = 0, volSum = 0;
  for (let i = 0; i < n; i++) {
    mfvSum += mfv[i];
    volSum += volumes[i];
    if (i >= 20) { mfvSum -= mfv[i - 20]; volSum -= volumes[i - 20]; }
    cmf20[i] = volSum > 0 ? mfvSum / volSum : 0;
  }

  // OBV
  const obv: number[] = new Array(n).fill(0);
  for (let i = 1; i < n; i++) {
    if (bars[i].close > bars[i - 1].close) obv[i] = obv[i - 1] + bars[i].volume;
    else if (bars[i].close < bars[i - 1].close) obv[i] = obv[i - 1] - bars[i].volume;
    else obv[i] = obv[i - 1];
  }

  // Bollinger bandwidth (20, 2sd) and its 20-bar average
  const bbWidth: number[] = new Array(n).fill(NaN);
  let sumC = 0, sumC2 = 0;
  for (let i = 0; i < n; i++) {
    sumC += closes[i];
    sumC2 += closes[i] * closes[i];
    if (i >= 20) { sumC -= closes[i - 20]; sumC2 -= closes[i - 20] * closes[i - 20]; }
    if (i >= 19) {
      const mean = sumC / 20;
      const variance = Math.max(0, sumC2 / 20 - mean * mean);
      const sd = Math.sqrt(variance);
      bbWidth[i] = mean > 0 ? (4 * sd) / mean : 0;
    }
  }
  const bbWidthAvg20: number[] = new Array(n).fill(NaN);
  for (let i = 19; i < n; i++) {
    let s = 0, c = 0;
    for (let j = Math.max(19, i - 19); j <= i; j++) { if (finite(bbWidth[j])) { s += bbWidth[j]; c++; } }
    if (c) bbWidthAvg20[i] = s / c;
  }

  // 5-day up/down volume ratio
  const upDownVol5: number[] = new Array(n).fill(1);
  for (let i = 0; i < n; i++) {
    let up = 0, down = 0;
    for (let j = Math.max(1, i - 4); j <= i; j++) {
      if (bars[j].close >= bars[j - 1].close) up += bars[j].volume;
      else down += bars[j].volume;
    }
    upDownVol5[i] = down > 0 ? up / down : up > 0 ? 99 : 1;
  }

  void cfg;
  return {
    n, ema10, ema21, sma50, sma200, atr14, atr10, atr50, rsi14,
    volAvg20, volAvg3, volAvg10, turnoverAvg20, cmf20, obv, bbWidth, bbWidthAvg20, upDownVol5,
  };
}

// ---------- assessment types ----------

export type EarlyFactors = {
  nearResistance: boolean;
  higherLow: boolean;
  emaMomentum: boolean;
  risingVolume: boolean;
  volumeExpansion: boolean;
  volumeStrong: boolean;
  sellingPressureFalling: boolean;
  accumulation: boolean;
  compression: boolean;
  venusBullish: boolean;
  higherHigh: boolean;
  bosBull: boolean;
  chochBull: boolean;
  demandReaction: boolean;
  aboveDemand: boolean;
  candleStrength: boolean;
  relativeStrength: boolean;
  breakout: boolean;
  regimeAllowed: boolean;
};

export type EarlyOverextension = {
  overextended: boolean;
  reasons: string[];
  distEma10Pct: number;
  distEma21Pct: number;
  distSma50Pct: number;
  extensionAtr: number;
  breakoutCandleAtr: number;
  breakoutCandlePct: number;
  distFromResistancePct: number;
  rrAtCurrent: number;
};

export type EarlyMetrics = {
  ema10: number;
  ema21: number;
  sma50: number;
  sma200: number;
  atr14: number;
  atrPct: number;
  rsi14: number;
  volRatio: number;
  turnoverRatio: number;
  turnoverAvg20: number;
  cmf20: number;
  upDownVol5: number;
  rs20: number;
  rs60: number;
  baseHeight: number;
  clv: number;
  bodyRatio: number;
};

export type EarlyTimeline = {
  firstWatchIndex: number | null;
  setupIndex: number | null;
  candidateIndex: number | null;
  confirmedIndex: number | null;
  lastBreakoutIndex: number | null;
  barsSinceFirstWatch: number | null;
  barsSinceCandidate: number | null;
  barsSinceBreakout: number | null;
  watchToCandidateBars: number | null;
  watchToConfirmedBars: number | null;
};

export type EarlyEntryAssessment = {
  index: number;
  date: string;
  timeframe: EarlyTimeframe;
  state: EarlyEntryState;
  rawState: EarlyEntryState;
  stage: 0 | 1 | 2 | 3;
  label: string;
  close: number;
  score: number;
  factors: EarlyFactors;
  resistance: number;
  supportSwingLow: number;
  demandZone: DemandZone | null;
  stopLoss: number | null;
  invalidationLevel: number | null;
  target1: number | null;
  rr: number;
  stopDistPct: number;
  suggestedRiskPct: number;
  overextension: EarlyOverextension;
  regime: MarketRegime;
  regimeAllowed: boolean;
  liquidityOk: boolean;
  validStop: boolean;
  reasons: string[];
  blockers: string[];
  invalidatedFrom?: EarlyEntryState;
  timeline: EarlyTimeline;
  metrics: EarlyMetrics;
  stale: boolean;
  dataAgeDays: number;
};

export type EarlyEntryOptions = {
  config?: Partial<EarlyEntryConfig>;
  overext?: Partial<EarlyOverextConfig>;
  /** Fallback regime if index bars are missing / too short (e.g. hourly context). */
  regimeOverride?: MarketRegime;
  /** Evaluation date YYYY-MM-DD for staleness checks (defaults to last bar date). */
  asOfDate?: string;
};

export type EarlyEntrySeriesOptions = EarlyEntryOptions & {
  /** When false, the last bar is NOT marked stale (used for historical scans). Default true. */
  applyStaleToLast?: boolean;
};

function mergeConfig(opts?: EarlyEntryOptions, base?: EarlyEntryConfig): EarlyEntryConfig {
  const b = base ?? (opts?.config?.timeframe === "1H" ? DEFAULT_HOURLY_EARLY_CONFIG : DEFAULT_DAILY_EARLY_CONFIG);
  if (!opts) return b;
  return {
    ...b,
    ...(opts.config ?? {}),
    overext: { ...b.overext, ...(opts.overext ?? {}), ...(opts.config?.overext ?? {}) },
    riskPct: { ...b.riskPct, ...(opts.config?.riskPct ?? {}) },
  };
}

function dayDiff(a: string, b: string): number {
  const ta = Date.parse(`${a}T00:00:00Z`);
  const tb = Date.parse(`${b}T00:00:00Z`);
  if (!finite(ta) || !finite(tb)) return 0;
  return Math.round((ta - tb) / 86_400_000);
}

function pctChange(closes: number[], i: number, n: number): number {
  if (i < n || closes[i - n] <= 0) return 0;
  return ((closes[i] - closes[i - n]) / closes[i - n]) * 100;
}

export type EarlySeriesResult = {
  assessments: EarlyEntryAssessment[];
  byIndex: Map<number, EarlyEntryAssessment>;
  config: EarlyEntryConfig;
};

/**
 * Causal scan over a full bar series. Each assessment at index i only uses
 * bars 0..i (pivots are only confirmed with `pivotRight` closed bars).
 */
export function scanEarlyEntrySeries(
  bars: EarlyBar[],
  indexBars: EarlyBar[] = [],
  opts: EarlyEntrySeriesOptions = {},
  baseConfig?: EarlyEntryConfig,
): EarlySeriesResult {
  const cfg = mergeConfig(opts, baseConfig);
  const n = bars.length;
  const assessments: EarlyEntryAssessment[] = [];
  const byIndex = new Map<number, EarlyEntryAssessment>();
  if (n === 0) return { assessments, byIndex, config: cfg };

  const f = buildFeatures(bars, cfg);
  const indexCtx = indexBars.length ? buildIndexContext(indexBars) : null;
  const idxCloses = indexCtx?.closes ?? [];
  const regimeOverride: MarketRegime =
    opts.regimeOverride ?? (indexCtx && indexCtx.closes.length >= 55 ? "NEUTRAL" : "NEUTRAL");

  // confirmed swing lists (values only, most recent last)
  const sh: { idx: number; val: number }[] = [];
  const sl: { idx: number; val: number }[] = [];
  // for each bar, we need the confirmed lists as of that bar: snapshot lengths
  // during the single forward loop so pushes happen before evaluating bar i.

  type Active = {
    state: EarlyEntryState;
    invalidation: number;
    startedIdx: number;
    lastIdx: number;
  };
  let active: Active | null = null;
  let lastBreakoutIdx: number | null = null;
  let brokenLevel: number | null = null;
  let firstWatchIdx: number | null = null;
  let setupIdx: number | null = null;
  let candidateIdx: number | null = null;

  const start = Math.max(1, cfg.minBars - 1);

  for (let i = 0; i < n; i++) {
    // confirm pivots whose right window ends exactly at i (causal)
    const p = i - cfg.pivotRight;
    if (p >= cfg.pivotLeft) {
      if (isPivotHigh(bars, p, cfg.pivotLeft, cfg.pivotRight)) sh.push({ idx: p, val: bars[p].high });
      if (isPivotLow(bars, p, cfg.pivotLeft, cfg.pivotRight)) sl.push({ idx: p, val: bars[p].low });
    }
    if (i < start) continue;

    const b = bars[i];
    const prev = bars[i - 1];
    const close = b.close;
    const open = b.open;
    const high = b.high;
    const low = b.low;

    const atr = f.atr14[i];
    const ema10 = f.ema10[i];
    const ema21 = f.ema21[i];
    const sma50 = f.sma50[i];
    const sma200 = f.sma200[i];

    const res = maxHigh(bars, i - cfg.resistanceLookback, i - 3);
    const baseLow = minLow(bars, i - cfg.shortResistanceLookback, i - 1);
    const swingLow10 = minLow(bars, i - 10, i - 1);
    const prevBarLow = prev.low;

    // index regime + RS
    let regime: MarketRegime = opts.regimeOverride ?? regimeOverride;
    let idxPos = -1;
    if (indexCtx) {
      idxPos = lastIndexAtOrBefore(indexCtx, b.date);
      if (idxPos >= 0 && idxPos < indexCtx.regimes.length) regime = indexCtx.regimes[idxPos];
    }
    const closeArr = bars.map((x) => x.close);
    const rs20Final = idxPos >= 20 ? pctChange(closeArr, i, 20) - pctChange(idxCloses, idxPos, 20) : pctChange(closeArr, i, 20);
    const rs60Final = idxPos >= 60 ? pctChange(closeArr, i, 60) - pctChange(idxCloses, idxPos, 60) : pctChange(closeArr, i, 60);
    const rs20 = rs20Final;

    if (!finite(res) || !finite(atr) || atr <= 0 || !finite(ema10) || !finite(ema21) || !finite(sma50)) {
      continue; // warmup
    }

    const atrPct = close > 0 ? (atr / close) * 100 : 0;
    const volAvg = f.volAvg20[i];
    const volRatio = volAvg > 0 ? b.volume / volAvg : 0;
    const turnover = b.turnover ?? close * b.volume;
    const toAvg = f.turnoverAvg20[i];
    const turnoverRatio = toAvg > 0 ? turnover / toAvg : 0;
    const liquidityOk = toAvg >= cfg.liquidityFloor;
    const cmf = f.cmf20[i];
    const udVol = f.upDownVol5[i];

    const emaMomentum =
      close > ema10 && close > ema21 && ema10 > ema21 &&
      ema10 > (f.ema10[i - 1] ?? ema10) && ema21 >= (f.ema21[i - 1] ?? ema21) * 0.9995;

    const distToResPct = res > 0 ? ((res - close) / res) * 100 : 0;
    const nearResistance =
      res > 0 && close <= res * 1.001 &&
      distToResPct <= Math.max(cfg.nearResistancePct * 100, atrPct * cfg.nearResistanceAtrMult);

    // structure
    const lastSH = sh.length ? sh[sh.length - 1] : null;
    const prevSH = sh.length >= 2 ? sh[sh.length - 2] : null;
    const lastSL = sl.length ? sl[sl.length - 1] : null;
    const prevSL = sl.length >= 2 ? sl[sl.length - 2] : null;
    const pivotHL = lastSL != null && prevSL != null && lastSL.val > prevSL.val * 1.0005;
    const rollLowRecent = minLow(bars, i - 9, i);
    const rollLowPrior = minLow(bars, i - 19, i - 10);
    const rollingHL = finite(rollLowRecent) && finite(rollLowPrior) && rollLowRecent > rollLowPrior * 1.0005;
    const higherLow = pivotHL || rollingHL;
    const higherHigh = lastSH != null && prevSH != null && lastSH.val > prevSH.val * 1.0005;
    const bosBull = lastSH != null && close > lastSH.val && prev.close <= lastSH.val;
    const chochBull =
      lastSH != null && close > lastSH.val && prev.close <= lastSH.val &&
      ((prevSH != null && lastSH.val < prevSH.val) || (lastSL != null && prevSL != null && lastSL.val < prevSL.val));
    const venusBullish = bosBull || chochBull || (higherHigh && higherLow);

    // demand zone
    const dz = findDemandZone(bars, i, 15);
    const aboveDemand = dz != null && close > dz.high && close <= dz.high * 1.08;
    let demandReaction = false;
    if (dz) {
      for (let k = Math.max(dz.impulseIndex, i - 4); k <= i; k++) {
        if (bars[k].low <= dz.high && bars[k].low >= dz.low * 0.995 && bars[k].close >= dz.low && bars[k].close > dz.high) {
          demandReaction = true; break;
        }
      }
      if (i - dz.impulseIndex <= 2) demandReaction = true;
    }

    // volume / accumulation / compression
    const risingVol = volRatio >= cfg.volRatioRise || (finite(f.volAvg3[i]) && finite(f.volAvg10[i]) && f.volAvg3[i] > f.volAvg10[i] * 1.05);
    const volumeExpansion = volRatio >= cfg.volExpansionMild || turnoverRatio >= cfg.turnoverExpansion;
    const volumeStrong = volRatio >= cfg.volExpansionStrong || (volumeExpansion && turnoverRatio >= cfg.turnoverExpansion * 1.35);

    let downVol5 = 0, downVolPrev5 = 0, downCandles5 = 0, downCandlesPrev5 = 0;
    for (let k = Math.max(1, i - 4); k <= i; k++) {
      if (bars[k].close < bars[k].open) { downVol5 += bars[k].volume; downCandles5++; }
    }
    for (let k = Math.max(1, i - 9); k <= Math.max(1, i - 5); k++) {
      if (bars[k].close < bars[k].open) { downVolPrev5 += bars[k].volume; downCandlesPrev5++; }
    }
    const sellingPressureFalling =
      downVolPrev5 > 0 ? downVol5 <= downVolPrev5 * 0.85 : downCandles5 <= Math.max(1, downCandlesPrev5);

    const obvRising = i >= 10 && f.obv[i] > f.obv[i - 10];
    const accumulation = cmf > 0 || udVol >= 1.25 || obvRising;

    const atrRatio = finite(f.atr10[i]) && finite(f.atr50[i]) && f.atr50[i] > 0 ? f.atr10[i] / f.atr50[i] : 1;
    const bbRatio = finite(f.bbWidth[i]) && finite(f.bbWidthAvg20[i]) && f.bbWidthAvg20[i] > 0 ? f.bbWidth[i] / f.bbWidthAvg20[i] : 1;
    const compression = atrRatio <= cfg.atrCompressionRatio || bbRatio <= cfg.bbCompressionRatio;

    // candle strength
    const range = high - low;
    const clv = range > 0 ? (close - low) / range : 0.5;
    const bodyRatio = range > 0 ? Math.abs(close - open) / range : 0;
    const candleStrength = close > open && clv >= 0.55 && bodyRatio >= 0.45;

    const relStrengthOk = rs20Final > 0 && (rs60Final > 0 || rs20Final > 1.0);

    // stops / targets / RR
    const lowAnchorCandidates: number[] = [];
    if (dz) lowAnchorCandidates.push(dz.low);
    const recentLow3 = minLow(bars, i - 3, i - 1);
    if (finite(recentLow3)) lowAnchorCandidates.push(recentLow3);
    lowAnchorCandidates.push(prevBarLow);
    const structuralLow = Math.min(...lowAnchorCandidates);
    const earlyStop = structuralLow - cfg.atrStopBuffer * atr;
    const breakoutStop = Math.min(low, structuralLow) - cfg.atrStopBuffer * atr;
    const baseHeight = Math.max((res - baseLow) || atr * 2, atr);
    const target1 = res + baseHeight * 2.0;

    const stopForBar = close > res ? breakoutStop : earlyStop;
    const stopLoss = stopForBar > 0 && stopForBar < close ? stopForBar : null;
    const stopDistPct = stopLoss != null && close > 0 ? ((close - stopLoss) / close) * 100 : 0;
    const validStop = stopLoss != null && stopDistPct >= cfg.minStopPct && stopDistPct <= cfg.maxStopPct;
    const riskPerShare = stopLoss != null ? close - stopLoss : 0;
    const rrAtCurrent = riskPerShare > 0 && target1 > close ? (target1 - close) / riskPerShare : 0;

    // overextension
    const distEma10Pct = finite(ema10) && ema10 > 0 ? ((close - ema10) / ema10) * 100 : 0;
    const distEma21Pct = finite(ema21) && ema21 > 0 ? ((close - ema21) / ema21) * 100 : 0;
    const distSma50Pct = finite(sma50) && sma50 > 0 ? ((close - sma50) / sma50) * 100 : 0;
    const extensionAtr = finite(ema21) && atr > 0 ? (close - ema21) / atr : 0;
    const breakoutCandleAtr = atr > 0 ? (close - open) / atr : 0;
    const breakoutCandlePct = open > 0 ? ((close - open) / open) * 100 : 0;
    const distFromResistancePct = res > 0 && close > res ? ((close - res) / res) * 100 : 0;

    const ovReasons: string[] = [];
    if (distEma10Pct > cfg.overext.distEma10Pct) ovReasons.push(`FAR_FROM_EMA10(${distEma10Pct.toFixed(1)}%)`);
    if (distEma21Pct > cfg.overext.distEma21Pct) ovReasons.push(`FAR_FROM_EMA21(${distEma21Pct.toFixed(1)}%)`);
    if (distSma50Pct > cfg.overext.distSma50Pct) ovReasons.push(`FAR_FROM_SMA50(${distSma50Pct.toFixed(1)}%)`);
    if (extensionAtr > cfg.overext.extensionAtr) ovReasons.push(`ATR_EXTENSION(${extensionAtr.toFixed(1)}x)`);
    if (breakoutCandleAtr > cfg.overext.breakoutCandleAtr) ovReasons.push(`BREAKOUT_CANDLE_SIZE(${breakoutCandleAtr.toFixed(1)}ATR)`);
    if (breakoutCandlePct > cfg.overext.breakoutCandlePct) ovReasons.push(`BREAKOUT_CANDLE_GAIN(${breakoutCandlePct.toFixed(1)}%)`);
    if (distFromResistancePct > cfg.overext.distFromResistancePct) ovReasons.push(`FAR_ABOVE_RESISTANCE(${distFromResistancePct.toFixed(1)}%)`);
    if (rrAtCurrent < cfg.overext.minRRAtCurrent) ovReasons.push(`RR_TOO_LOW(${rrAtCurrent.toFixed(2)})`);
    const overextension: EarlyOverextension = {
      overextended: ovReasons.length > 0,
      reasons: ovReasons,
      distEma10Pct: Number(distEma10Pct.toFixed(2)),
      distEma21Pct: Number(distEma21Pct.toFixed(2)),
      distSma50Pct: Number(distSma50Pct.toFixed(2)),
      extensionAtr: Number(extensionAtr.toFixed(2)),
      breakoutCandleAtr: Number(breakoutCandleAtr.toFixed(2)),
      breakoutCandlePct: Number(breakoutCandlePct.toFixed(2)),
      distFromResistancePct: Number(distFromResistancePct.toFixed(2)),
      rrAtCurrent: Number(rrAtCurrent.toFixed(2)),
    };

    const breakout = close > res;
    const breakoutToday = breakout && close > open;

    // Stage-1 score
    let score = 0;
    if (nearResistance) score += 20;
    if (higherLow) score += 15;
    if (emaMomentum) score += 15;
    if (risingVol) score += 10;
    if (sellingPressureFalling) score += 10;
    if (accumulation) score += 10;
    if (compression) score += 10;
    if (venusBullish) score += 5;
    if (demandReaction) score += 5;

    const regimeAllowed = regime !== "BEAR";
    const factors: EarlyFactors = {
      nearResistance, higherLow, emaMomentum, risingVolume: risingVol,
      volumeExpansion, volumeStrong, sellingPressureFalling, accumulation, compression,
      venusBullish, higherHigh, bosBull, chochBull, demandReaction, aboveDemand,
      candleStrength, relativeStrength: relStrengthOk, breakout,
      regimeAllowed,
    };

    const reasons: string[] = [];
    const blockers: string[] = [];
    let state: EarlyEntryState = "NO_SETUP";
    let stage: 0 | 1 | 2 | 3 = 0;
    let invalidatedFrom: EarlyEntryState | undefined;

    // invalidation of a previously active setup (auto-remove)
    if (active && i - active.startedIdx <= 20 && (close < active.invalidation || (regime === "BEAR" && !breakoutToday))) {
      state = "INVALIDATED";
      stage = 0;
      invalidatedFrom = active.state;
      reasons.push(
        close < active.invalidation
          ? `setup invalidated: close ${close.toFixed(2)} below invalidation ${active.invalidation.toFixed(2)}`
          : "setup invalidated: market regime turned BEAR",
      );
      active = null;
      firstWatchIdx = null; setupIdx = null; candidateIdx = null;
    } else if (active && i - active.startedIdx > 20) {
      active = null;
    }

    if (state !== "INVALIDATED") {
      if (breakoutToday) {
        // Stage 3 evaluation
        const structureBull = venusBullish || bosBull || chochBull || higherLow;
        if (volRatio < cfg.volExpansionStrong) blockers.push("VOLUME_NOT_STRONG");
        if (volRatio < cfg.volExpansionMild && turnoverRatio < cfg.turnoverExpansion) blockers.push("WEAK_VOLUME");
        if (!candleStrength) blockers.push("WEAK_CANDLE");
        if (!relStrengthOk) blockers.push("NO_RELATIVE_STRENGTH");
        if (!structureBull) blockers.push("NO_BULL_STRUCTURE");
        if (!regimeAllowed) blockers.push("BEAR_REGIME");
        if (!liquidityOk) blockers.push("ILLIQUID");
        if (!validStop) blockers.push("INVALID_STOP");
        if (!overextension.overextended && rrAtCurrent < cfg.minRR) blockers.push("RR_TOO_LOW");

        const confirmedCore =
          volumeStrong && candleStrength && relStrengthOk && structureBull && regimeAllowed && liquidityOk;
        const confirmed = confirmedCore && validStop && !overextension.overextended && rrAtCurrent >= cfg.minRR;

        lastBreakoutIdx = i;
        brokenLevel = res;

        if (confirmed) {
          state = "CONFIRMED_BUY";
          stage = 3;
          reasons.push("actual breakout close above resistance");
          reasons.push(`volume ${volRatio.toFixed(2)}x avg`);
          reasons.push(`candle strength clv ${clv.toFixed(2)} body ${bodyRatio.toFixed(2)}`);
          reasons.push(`relative strength RS20 ${rs20Final.toFixed(2)}`);
          reasons.push(`${regime} regime permitted`);
          if (firstWatchIdx == null) firstWatchIdx = i;
        } else if (confirmedCore && (overextension.overextended || rrAtCurrent < cfg.minRR)) {
          state = "MISSED_ENTRY_DO_NOT_CHASE";
          stage = 3;
          reasons.push("breakout confirmed but price is overextended");
          for (const r of overextension.reasons) reasons.push(r);
          if (firstWatchIdx == null) firstWatchIdx = i;
        } else if (overextension.overextended && (risingVol || candleStrength)) {
          state = "MISSED_ENTRY_DO_NOT_CHASE";
          stage = 3;
          reasons.push("price already extended — wait for pullback/retest");
          for (const r of overextension.reasons) reasons.push(r);
        } else {
          state = "NO_SETUP";
          stage = 0;
        }
      } else {
        // post-breakout chase guard: still above broken level and extended
        const breakoutAge = lastBreakoutIdx != null ? i - lastBreakoutIdx : null;
        const extendedAfterBreakout =
          lastBreakoutIdx != null && brokenLevel != null && breakoutAge != null &&
          breakoutAge >= 1 && breakoutAge <= cfg.missedWindowBars &&
          close > brokenLevel * (1 + cfg.missedDistancePct / 100);

        if (lastBreakoutIdx != null && brokenLevel != null && close <= brokenLevel) {
          // pulled back to / below the broken level -> reset breakout tracking (valid retest zone)
          lastBreakoutIdx = null;
          brokenLevel = null;
          firstWatchIdx = null;
          setupIdx = null;
          candidateIdx = null;
          active = null;
        }

        if (extendedAfterBreakout && (overextension.overextended || close > brokenLevel! * (1 + cfg.missedDistancePct / 100))) {
          state = "MISSED_ENTRY_DO_NOT_CHASE";
          stage = 3;
          reasons.push("price already above broken resistance — do not chase");
          for (const r of overextension.reasons) reasons.push(r);
          blockers.push("EXTENDED_AFTER_BREAKOUT");
        } else {
          // Stage 2 EARLY BUY CANDIDATE
          const candidateCore =
            nearResistance && emaMomentum && higherLow && venusBullish &&
            (aboveDemand || demandReaction) && volumeExpansion && accumulation &&
            (compression || sellingPressureFalling) && regimeAllowed && liquidityOk &&
            validStop && !overextension.overextended && rrAtCurrent >= cfg.minRR &&
            score >= cfg.candidateMinScore;

          if (candidateCore) {
            state = "EARLY_BUY_CANDIDATE";
            stage = 2;
            reasons.push("early structure: higher low + EMA10>EMA21 momentum");
            reasons.push("Venus bullish structure (BOS/CHoCH)");
            reasons.push("price above demand zone / bullish order block");
            reasons.push(`volume expansion ${volRatio.toFixed(2)}x / turnover ${turnoverRatio.toFixed(2)}x`);
            reasons.push(`pre-computed stop ${stopLoss!.toFixed(2)} (${stopDistPct.toFixed(1)}%) RR ${rrAtCurrent.toFixed(2)}`);
            if (firstWatchIdx == null) firstWatchIdx = Math.max(0, i - 1);
            if (setupIdx == null) setupIdx = i;
            candidateIdx = i;
          } else {
            const watchCore =
              regimeAllowed && liquidityOk && !overextension.overextended &&
              emaMomentum && (nearResistance || demandReaction) &&
              (compression || accumulation || risingVol) &&
              score >= cfg.watchMinScore &&
              close <= res * 1.001;

            const setupOk =
              watchCore && nearResistance && higherLow && (compression || sellingPressureFalling) &&
              accumulation && (risingVol || volumeExpansion) && venusBullish && demandReaction &&
              score >= cfg.setupMinScore;

            if (!liquidityOk) blockers.push("ILLIQUID");
            if (!regimeAllowed) blockers.push("BEAR_REGIME");
            if (overextension.overextended) for (const r of overextension.reasons) blockers.push(r);
            if (close > res * 1.001) blockers.push("ALREADY_BREAKOUT_LEVEL");
            if (!emaMomentum) blockers.push("NO_EMA_MOMENTUM");
            if (!accumulation) blockers.push("NO_ACCUMULATION");
            if (!nearResistance && score < cfg.watchMinScore) blockers.push("NOT_NEAR_RESISTANCE");
            if (validStop && rrAtCurrent < cfg.minRR) blockers.push("RR_TOO_LOW");

            if (setupOk) {
              state = "EARLY_BUY_SETUP";
              stage = 1;
              reasons.push("pre-breakout setup: near resistance, higher low, EMA momentum");
              reasons.push("compression + accumulation + volume rise + Venus bullish structure");
              reasons.push("demand zone / bullish OB reaction");
              if (firstWatchIdx == null) firstWatchIdx = i;
              if (setupIdx == null) setupIdx = i;
            } else if (watchCore) {
              state = "PRE_BREAKOUT_WATCH";
              stage = 1;
              reasons.push("watching: building structure near resistance");
              if (firstWatchIdx == null) firstWatchIdx = i;
            } else {
              state = "NO_SETUP";
              stage = 0;
            }
          }
        }
      }
    }

    // track active setup for invalidation (auto-remove on next bars)
    if (state === "PRE_BREAKOUT_WATCH" || state === "EARLY_BUY_SETUP" || state === "EARLY_BUY_CANDIDATE") {
      if (stopLoss != null) {
        active = {
          state,
          invalidation: stopLoss,
          startedIdx: state === "PRE_BREAKOUT_WATCH" || state === "EARLY_BUY_SETUP" ? (firstWatchIdx ?? i) : i,
          lastIdx: i,
        };
      }
    }
    if (state === "MISSED_ENTRY_DO_NOT_CHASE" || state === "NO_SETUP") {
      // keep `active` only when a watch/setup is still alive; otherwise clear it
      if (state === "NO_SETUP" && active && i - active.lastIdx > 3) active = null;
    }
    if (state === "CONFIRMED_BUY") {
      candidateIdx = candidateIdx; // keep for delay measurement
    }
    if (state === "INVALIDATED") {
      // sequence resets already
    }

    // risk sizing (small early, full confirmed)
    let suggestedRiskPct = 0;
    if (state === "EARLY_BUY_CANDIDATE") suggestedRiskPct = regime === "NEUTRAL" ? cfg.riskPct.candidate / 2 : cfg.riskPct.candidate;
    else if (state === "CONFIRMED_BUY") suggestedRiskPct = regime === "NEUTRAL" ? cfg.riskPct.confirmed / 2 : cfg.riskPct.confirmed;

    const timeline: EarlyTimeline = {
      firstWatchIndex: firstWatchIdx,
      setupIndex: setupIdx,
      candidateIndex: candidateIdx,
      confirmedIndex: state === "CONFIRMED_BUY" ? i : null,
      lastBreakoutIndex: lastBreakoutIdx,
      barsSinceFirstWatch: firstWatchIdx != null ? i - firstWatchIdx : null,
      barsSinceCandidate: candidateIdx != null ? i - candidateIdx : null,
      barsSinceBreakout: lastBreakoutIdx != null ? i - lastBreakoutIdx : null,
      watchToCandidateBars: firstWatchIdx != null && candidateIdx != null ? candidateIdx - firstWatchIdx : null,
      watchToConfirmedBars: firstWatchIdx != null && state === "CONFIRMED_BUY" ? i - firstWatchIdx : null,
    };

    const metrics: EarlyMetrics = {
      ema10: Number(ema10.toFixed(4)),
      ema21: Number(ema21.toFixed(4)),
      sma50: Number(sma50.toFixed(4)),
      sma200: Number.isFinite(sma200) ? Number(sma200.toFixed(4)) : 0,
      atr14: Number(atr.toFixed(4)),
      atrPct: Number(atrPct.toFixed(2)),
      rsi14: Number.isFinite(f.rsi14[i]) ? Number(f.rsi14[i].toFixed(2)) : 0,
      volRatio: Number(volRatio.toFixed(2)),
      turnoverRatio: Number(turnoverRatio.toFixed(2)),
      turnoverAvg20: Number(toAvg.toFixed(2)),
      cmf20: Number(cmf.toFixed(4)),
      upDownVol5: Number(udVol.toFixed(2)),
      rs20: Number(rs20Final.toFixed(2)),
      rs60: Number(rs60Final.toFixed(2)),
      baseHeight: Number(baseHeight.toFixed(4)),
      clv: Number(clv.toFixed(3)),
      bodyRatio: Number(bodyRatio.toFixed(3)),
    };

    const assessment: EarlyEntryAssessment = {
      index: i,
      date: b.date,
      timeframe: cfg.timeframe,
      state,
      rawState: state,
      stage,
      label: EARLY_STATE_LABEL[state],
      close,
      score,
      factors,
      resistance: Number(res.toFixed(4)),
      supportSwingLow: Number((finite(swingLow10) ? swingLow10 : low).toFixed(4)),
      demandZone: dz ? { ...dz } : null,
      stopLoss: stopLoss != null ? Number(stopLoss.toFixed(4)) : null,
      invalidationLevel: stopLoss != null ? Number(stopLoss.toFixed(4)) : null,
      target1: Number(target1.toFixed(4)),
      rr: Number(rrAtCurrent.toFixed(2)),
      stopDistPct: Number(stopDistPct.toFixed(2)),
      suggestedRiskPct,
      overextension,
      regime,
      regimeAllowed,
      liquidityOk,
      validStop,
      reasons,
      blockers,
      invalidatedFrom,
      timeline,
      metrics,
      stale: false,
      dataAgeDays: 0,
    };

    assessments.push(assessment);
    byIndex.set(i, assessment);
  }

  // staleness applies to the latest assessment only (historical bars are not stale)
  const last = assessments.length ? assessments[assessments.length - 1] : null;
  if (last && opts.applyStaleToLast !== false) {
    const asOf = opts.asOfDate ?? bars[n - 1].date;
    const age = dayDiff(asOf, bars[n - 1].date);
    if (age > cfg.staleAfterDays) {
      last.stale = true;
      last.dataAgeDays = age;
      last.rawState = last.state;
      last.state = "STALE_DATA";
      last.label = EARLY_STATE_LABEL.STALE_DATA;
      last.stage = 0;
      last.suggestedRiskPct = 0;
      last.blockers = [...last.blockers, `STALE_DATA(${age}d old)`];
      last.reasons = [...last.reasons, `data is ${age} days old — new entries blocked`];
    } else {
      last.dataAgeDays = age;
    }
  }

  return { assessments, byIndex, config: cfg };
}

export type EarlyEntryResult = {
  symbol: string;
  timeframe: EarlyTimeframe;
  asOfDate: string;
  lastDate: string;
  assessment: EarlyEntryAssessment | null;
  series: EarlyEntryAssessment[];
  liveStale: boolean;
  liveAgeDays: number;
  config: EarlyEntryConfig;
};

export type EvaluateEarlyEntryInput = {
  symbol: string;
  bars: EarlyBar[];
  indexBars?: EarlyBar[];
  timeframe?: EarlyTimeframe;
  asOfDate?: string;
  todayDate?: string;
  options?: EarlyEntryOptions;
};

/**
 * Evaluate the latest closed bar of a symbol. `asOfDate` is the evaluation
 * date used for the stale-data gate (defaults to the last bar date).
 */
export function evaluateEarlyEntry(input: EvaluateEarlyEntryInput): EarlyEntryResult {
  const tf = input.timeframe ?? "1D";
  const base = tf === "1H" ? DEFAULT_HOURLY_EARLY_CONFIG : DEFAULT_DAILY_EARLY_CONFIG;
  const opts: EarlyEntrySeriesOptions = {
    ...(input.options ?? {}),
    config: { ...(input.options?.config ?? {}), timeframe: tf },
    asOfDate: input.asOfDate ?? input.bars[input.bars.length - 1]?.date,
    applyStaleToLast: true,
  };
  const res = scanEarlyEntrySeries(input.bars, input.indexBars ?? [], opts, base);
  const assessments = res.assessments;
  const last = assessments.length ? assessments[assessments.length - 1] : null;
  const lastDate = input.bars.length ? input.bars[input.bars.length - 1].date : "";
  const today = input.todayDate ?? new Date().toISOString().slice(0, 10);
  const liveAgeDays = lastDate ? Math.max(0, dayDiff(today, lastDate)) : 0;
  return {
    symbol: input.symbol,
    timeframe: tf,
    asOfDate: input.asOfDate ?? lastDate,
    lastDate,
    assessment: last,
    series: assessments,
    liveStale: !lastDate || liveAgeDays > res.config.staleAfterDays,
    liveAgeDays,
    config: res.config,
  };
}

/** Convenience: stage of an assessment as a short Devanagari-friendly label. */
export function earlyStateBadge(state: EarlyEntryState): string {
  return EARLY_STATE_SHORT[state];
}

/** True when the state is an actionable early-entry candidate (stage 2). */
export function isEarlyCandidate(state: EarlyEntryState): boolean {
  return state === "EARLY_BUY_CANDIDATE";
}

/** True when the state is a confirmed, non-overextended breakout (stage 3). */
export function isConfirmedBuy(state: EarlyEntryState): boolean {
  return state === "CONFIRMED_BUY";
}
