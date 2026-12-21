// ─── Probability Analysis Engine (pure) ─────────────────────────────────────
// Scores the chance of an upside move over the next 1 / 3 / 5 sessions from
// real daily bars only. This is NOT a second Level Trading engine: it never
// confirms a BUY and never relaxes R1–R8. Its raw technical score is turned
// into a probability ONLY through out-of-sample calibration (see
// calibrateBands): if the pooled historical sample is too small, or the
// held-out test period is too small, the probability stays null and the UI
// must show "PROBABILITY NOT VALIDATED".
//
// No look-ahead: features at session t use bars[0..t] only. Backtest labels
// use bars[t+h], which is correct for evaluation but is never fed back into
// the feature at t.

import { median } from "../level-trading/indicators";
import type { Bar } from "../level-trading/types";

export const PROBABILITY_VERSION = "prob-1.0.0";
export const HORIZONS = [1, 3, 5] as const;
export type Horizon = (typeof HORIZONS)[number];

/** Minimum real bars before any feature is trusted (needs SMA200 window). */
export const MIN_BARS_FOR_FEATURES = 210;
/** Data-confidence tiers by real bar count. */
export const CONFIDENCE_BARS = { high: 252, medium: 126 };

export type RegimeLabel = "bullish" | "bearish" | "sideways" | "unknown";

export type FeatureSet = {
  // raw measured values (null = not computable from real data)
  close: number;
  sma20: number | null;
  sma50: number | null;
  sma200: number | null;
  ema12: number | null;
  ema26: number | null;
  rsi14: number | null;
  macdHist: number | null;
  adx14: number | null;
  atr14: number | null;
  atrPct: number | null;
  vol5vs20: number | null;
  obvSlope20: number | null;
  upDayShare20: number | null;
  distToHigh20Pct: number | null; // <=0: % below the prior 20-session high
  rangeCompression: number | null; // last-10d range / prior-10d range
  prevBreakout: "success" | "failure" | "none" | null;
  relStrength63: number | null; // stock 63d % − index 63d %
  sectorRel63: number | null; // stock 63d % − sector median 63d %
  indexRegime: RegimeLabel;
  gapDays60: number;
  limitLocks60: number;
  // per-component scores in [-1, 1]; null when the input is unavailable
  components: Record<string, number | null>;
  /** Weighted mean of available components, in [-1, 1]. */
  score: number | null;
  /** Share of total weight that had data (0..1). */
  coverage: number;
};

const WEIGHTS: Record<string, number> = {
  regime: 0.08,
  trendStructure: 0.16,
  emaCross: 0.06,
  rsiMomentum: 0.1,
  macdMomentum: 0.12,
  adxStrength: 0.06,
  volume: 0.12,
  obv: 0.06,
  relativeStrength: 0.12,
  breakoutProximity: 0.06,
  prevBreakout: 0.04,
  compression: 0.02,
};
export const COMPONENT_WEIGHTS = WEIGHTS;

const clamp = (v: number, lo = -1, hi = 1) => Math.max(lo, Math.min(hi, v));
const mean = (xs: number[]) => (xs.length ? xs.reduce((s, v) => s + v, 0) / xs.length : null);

// ─── Indicator series (index t uses bars[0..t] only) ────────────────────────

function smaSeries(values: number[], period: number): Array<number | null> {
  const out: Array<number | null> = new Array(values.length).fill(null);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

function emaSeries(values: number[], period: number): Array<number | null> {
  const out: Array<number | null> = new Array(values.length).fill(null);
  if (values.length < period) return out;
  const k = 2 / (period + 1);
  let e = values.slice(0, period).reduce((s, v) => s + v, 0) / period;
  out[period - 1] = e;
  for (let i = period; i < values.length; i++) {
    e = values[i] * k + e * (1 - k);
    out[i] = e;
  }
  return out;
}

function rsiSeries(closes: number[], period = 14): Array<number | null> {
  const out: Array<number | null> = new Array(closes.length).fill(null);
  if (closes.length <= period) return out;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const d = closes[i] - closes[i - 1];
    if (d >= 0) gain += d;
    else loss -= d;
  }
  let ag = gain / period;
  let al = loss / period;
  out[period] = al === 0 ? 100 : 100 - 100 / (1 + ag / al);
  for (let i = period + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    ag = (ag * (period - 1) + Math.max(d, 0)) / period;
    al = (al * (period - 1) + Math.max(-d, 0)) / period;
    out[i] = al === 0 ? 100 : 100 - 100 / (1 + ag / al);
  }
  return out;
}

function macdHistSeries(closes: number[]): Array<number | null> {
  const e12 = emaSeries(closes, 12);
  const e26 = emaSeries(closes, 26);
  const line: Array<number | null> = closes.map((_, i) =>
    e12[i] !== null && e26[i] !== null ? (e12[i] as number) - (e26[i] as number) : null,
  );
  const vals = line.filter((v): v is number => v !== null);
  const sigFull = emaSeries(vals, 9);
  const out: Array<number | null> = new Array(closes.length).fill(null);
  let j = 0;
  for (let i = 0; i < closes.length; i++) {
    if (line[i] === null) continue;
    const s = sigFull[j++];
    if (s !== null && s !== undefined) out[i] = (line[i] as number) - s;
  }
  return out;
}

function adxSeries(bars: Bar[], period = 14): Array<number | null> {
  const out: Array<number | null> = new Array(bars.length).fill(null);
  if (bars.length < period * 2) return out;
  const tr: number[] = [];
  const pdm: number[] = [];
  const mdm: number[] = [];
  for (let i = 1; i < bars.length; i++) {
    const b = bars[i];
    const p = bars[i - 1];
    tr.push(Math.max(b.high - b.low, Math.abs(b.high - p.close), Math.abs(b.low - p.close)));
    const up = b.high - p.high;
    const dn = p.low - b.low;
    pdm.push(up > dn && up > 0 ? up : 0);
    mdm.push(dn > up && dn > 0 ? dn : 0);
  }
  const smooth = (xs: number[]) => {
    const o: number[] = [];
    let s = xs.slice(0, period).reduce((a, v) => a + v, 0);
    o.push(s);
    for (let i = period; i < xs.length; i++) {
      s = s - s / period + xs[i];
      o.push(s);
    }
    return o;
  };
  const str = smooth(tr);
  const sp = smooth(pdm);
  const sm = smooth(mdm);
  const dx: Array<number | null> = new Array(bars.length).fill(null);
  for (let i = 0; i < str.length; i++) {
    if (str[i] <= 0) continue;
    const p = (100 * sp[i]) / str[i];
    const m = (100 * sm[i]) / str[i];
    dx[i + 1] = p + m === 0 ? 0 : (100 * Math.abs(p - m)) / (p + m);
  }
  const seedAt = period; // first smoothing window ends at bars index period
  const dxVals = dx.slice(seedAt).filter((v): v is number => v !== null);
  if (dxVals.length < period) return out;
  let adx = dxVals.slice(0, period).reduce((s, v) => s + v, 0) / period;
  out[seedAt + period - 1] = adx;
  for (let i = period; i < dxVals.length; i++) {
    adx = (adx * (period - 1) + dxVals[i]) / period;
    out[seedAt + i] = adx;
  }
  return out;
}

function atrSeries(bars: Bar[], period = 14): Array<number | null> {
  const out: Array<number | null> = new Array(bars.length).fill(null);
  const trs: number[] = [];
  for (let i = 1; i < bars.length; i++) {
    const b = bars[i];
    const pc = bars[i - 1].close;
    trs.push(Math.max(b.high - b.low, Math.abs(b.high - pc), Math.abs(b.low - pc)));
  }
  let atrSum = 0;
  for (let i = 0; i < trs.length; i++) {
    atrSum += trs[i];
    if (i >= period) atrSum -= trs[i - period];
    if (i >= period - 1) out[i + 1] = atrSum / period;
  }
  return out;
}

export type SeriesBundle = {
  sma20: Array<number | null>;
  sma50: Array<number | null>;
  sma200: Array<number | null>;
  ema12: Array<number | null>;
  ema26: Array<number | null>;
  rsi: Array<number | null>;
  macdHist: Array<number | null>;
  adx: Array<number | null>;
  atr: Array<number | null>;
  obv: number[];
  high20: Array<number | null>;
  high10: Array<number | null>;
  low10: Array<number | null>;
  prevBreakoutAt: Array<FeatureSet["prevBreakout"]>;
  gapLimit60: Array<{ gapDays60: number; limitLocks60: number }>;
};

// Rolling max/min of a bar array's high/low (slide window, O(1) amortised).
function rollingHigh(bars: Bar[], period: number): Array<number | null> {
  const out: Array<number | null> = new Array(bars.length).fill(null);
  for (let i = period - 1; i < bars.length; i++) {
    out[i] = Math.max(...bars.slice(i - period + 1, i + 1).map((b) => b.high));
  }
  return out;
}
function rollingLow(bars: Bar[], period: number): Array<number | null> {
  const out: Array<number | null> = new Array(bars.length).fill(null);
  for (let i = period - 1; i < bars.length; i++) {
    out[i] = Math.min(...bars.slice(i - period + 1, i + 1).map((b) => b.low));
  }
  return out;
}

/** Precompute every series once per symbol: O(n) total, reused for all t. */
export function buildSeries(bars: Bar[]): SeriesBundle {
  const closes = bars.map((b) => b.close);
  const obv = [0];
  for (let i = 1; i < bars.length; i++) {
    const dir = bars[i].close > bars[i - 1].close ? 1 : bars[i].close < bars[i - 1].close ? -1 : 0;
    obv.push(obv[i - 1] + dir * (bars[i].volume ?? 0));
  }
  return {
    sma20: smaSeries(closes, 20),
    sma50: smaSeries(closes, 50),
    sma200: smaSeries(closes, 200),
    ema12: emaSeries(closes, 12),
    ema26: emaSeries(closes, 26),
    rsi: rsiSeries(closes),
    macdHist: macdHistSeries(closes),
    adx: adxSeries(bars),
    atr: atrSeries(bars),
    obv,
    high20: rollingHigh(bars, 20),
    high10: rollingHigh(bars, 10),
    low10: rollingLow(bars, 10),
    prevBreakoutAt: computePrevBreakoutAt(bars),
    gapLimit60: computeGapLimit60(bars),
  };
}

function computePrevBreakoutAt(bars: Bar[]): Array<FeatureSet["prevBreakout"]> {
  const out: Array<FeatureSet["prevBreakout"]> = new Array(bars.length).fill("none");
  const h20 = rollingHigh(bars, 20);
  let cur: FeatureSet["prevBreakout"] = "none";
  for (let t = 0; t < bars.length; t++) {
    const i = t - 5;
    if (i >= 21 && i < bars.length) {
      const ph = h20[i - 1];
      if (ph !== null && bars[i].close > ph) cur = bars[i + 5] ? (bars[i + 5].close > bars[i].close ? "success" : "failure") : "none";
    }
    out[t] = cur;
  }
  return out;
}

function computeGapLimit60(bars: Bar[]): Array<{ gapDays60: number; limitLocks60: number }> {
  const out: Array<{ gapDays60: number; limitLocks60: number }> = new Array(bars.length);
  let gap = 0;
  let lock = 0;
  for (let t = 0; t < bars.length; t++) {
    if (t >= 1) {
      const chg = bars[t].close / bars[t - 1].close - 1;
      if (Math.abs(chg) * 100 >= 9.5) lock++;
      const gr = bars[t].open / bars[t - 1].close - 1;
      if (gr > 0.03 || gr < -0.03) gap++;
    }
    if (t - 60 >= 1) {
      const o = t - 60;
      const chg = bars[o].close / bars[o - 1].close - 1;
      if (Math.abs(chg) * 100 >= 9.5) lock--;
      const gr = bars[o].open / bars[o - 1].close - 1;
      if (gr > 0.03 || gr < -0.03) gap--;
    }
    out[t] = { gapDays60: gap, limitLocks60: lock };
  }
  return out;
}

// ─── Index context (aligned by date; never uses future index bars) ──────────

export type IndexContext = {
  closesByDate: Map<string, number>;
  /** 63-session return ending at a given date, or null. */
  ret63At: Map<string, number | null>;
  sma50At: Map<string, number | null>;
  sma200At: Map<string, number | null>;
};

export function buildIndexContext(indexBars: Bar[]): IndexContext {
  const closes = indexBars.map((b) => b.close);
  const s50 = smaSeries(closes, 50);
  const s200 = smaSeries(closes, 200);
  const closesByDate = new Map<string, number>();
  const ret63At = new Map<string, number | null>();
  const sma50At = new Map<string, number | null>();
  const sma200At = new Map<string, number | null>();
  indexBars.forEach((b, i) => {
    closesByDate.set(b.date, b.close);
    sma50At.set(b.date, s50[i]);
    sma200At.set(b.date, s200[i]);
    ret63At.set(b.date, i >= 63 && closes[i - 63] > 0 ? (closes[i] / closes[i - 63] - 1) * 100 : null);
  });
  return { closesByDate, ret63At, sma50At, sma200At };
}

export function regimeAt(ctx: IndexContext, date: string): RegimeLabel {
  const c = ctx.closesByDate.get(date);
  const s50 = ctx.sma50At.get(date);
  const s200 = ctx.sma200At.get(date);
  if (c === undefined || s50 == null || s200 == null) return "unknown";
  if (c > s50 && s50 > s200) return "bullish";
  if (c < s50 && s50 < s200) return "bearish";
  return "sideways";
}

// ─── Features at one session ────────────────────────────────────────────────

export function featuresAt(
  bars: Bar[],
  s: SeriesBundle,
  t: number,
  opts: { index?: IndexContext; sectorMedian63?: number | null },
): FeatureSet {
  const b = bars[t];
  const close = b.close;
  const sma20 = s.sma20[t];
  const sma50 = s.sma50[t];
  const sma200 = s.sma200[t];
  const ema12 = s.ema12[t];
  const ema26 = s.ema26[t];
  const rsi = s.rsi[t];
  const macdHist = s.macdHist[t];
  const macdPrev = t > 0 ? s.macdHist[t - 1] : null;
  const adx = s.adx[t];
  const atr = s.atr[t];
  const atrPct = atr !== null && close > 0 ? (atr / close) * 100 : null;

  const vols = bars.slice(Math.max(0, t - 19), t + 1).map((x) => x.volume ?? 0);
  const vol5 = mean(vols.slice(-5));
  const vol20 = mean(vols);
  const vol5vs20 = vol5 !== null && vol20 && vol20 > 0 ? vol5 / vol20 : null;
  const obvSlope20 = t >= 20 ? s.obv[t] - s.obv[t - 20] : null;
  const last20 = bars.slice(Math.max(0, t - 19), t + 1);
  const upDays = last20.filter((x, i, a) => i > 0 && x.close > a[i - 1].close).length;
  const upDayShare20 = last20.length > 1 ? upDays / (last20.length - 1) : null;

  const high20 = t >= 1 ? (s.high20?.[t - 1] ?? null) : null;
  const distToHigh20Pct = high20 && high20 > 0 ? (close / high20 - 1) * 100 : null;

  let rangeCompression: number | null = null;
  if (t >= 20 && s.high10 && s.low10) {
    const r1 = (s.high10[t] ?? 0) - (s.low10[t] ?? 0);
    const r0h = s.high10[t - 10];
    const r0l = s.low10[t - 10];
    const r0 = r0h !== null && r0h !== undefined && r0l !== null && r0l !== undefined ? r0h - r0l : null;
    rangeCompression = r0 !== null && r0 > 0 ? r1 / r0 : null;
  }

  // Most recent breakout already resolved by session t (no future data).
  // Precomputed once in buildSeries; fallback loop kept for old bundles.
  let prevBreakout: FeatureSet["prevBreakout"] = s.prevBreakoutAt?.[t] ?? "none";
  if (!s.prevBreakoutAt) {
    for (let i = Math.max(21, t - 60); i <= t - 5 && i < bars.length; i++) {
      const ph = Math.max(...bars.slice(i - 20, i).map((x) => x.high));
      if (bars[i].close > ph) {
        prevBreakout = bars[i + 5].close > bars[i].close ? "success" : "failure";
      }
    }
  }

  const ret63 = t >= 63 && bars[t - 63].close > 0 ? (close / bars[t - 63].close - 1) * 100 : null;
  const idxRet63 = opts.index?.ret63At.get(b.date) ?? null;
  const relStrength63 = ret63 !== null && idxRet63 !== null ? ret63 - idxRet63 : null;
  const sectorRel63 =
    ret63 !== null && opts.sectorMedian63 !== null && opts.sectorMedian63 !== undefined
      ? ret63 - opts.sectorMedian63
      : null;

  const regime = opts.index ? regimeAt(opts.index, b.date) : "unknown";

  const gl = s.gapLimit60?.[t];
  let gapDays60 = gl?.gapDays60 ?? 0;
  let limitLocks60 = gl?.limitLocks60 ?? 0;
  if (!s.gapLimit60) {
    gapDays60 = 0; limitLocks60 = 0;
    for (let i = Math.max(1, t - 59); i <= t; i++) {
      const chg = bars[i].close / bars[i - 1].close - 1;
      if (Math.abs(chg) * 100 >= 9.5) limitLocks60++;
      const gr = bars[i].open / bars[i - 1].close - 1;
      if (gr > 0.03 || gr < -0.03) gapDays60++;
    }
  }

  // ── Component scores ──
  const c: Record<string, number | null> = {};
  c.regime = regime === "bullish" ? 1 : regime === "bearish" ? -1 : regime === "sideways" ? 0 : null;

  let trend: number | null = null;
  if (sma50 !== null || sma200 !== null) {
    let pts = 0;
    let n = 0;
    if (sma50 !== null) { pts += close > sma50 ? 0.45 : -0.45; n++; }
    if (sma200 !== null) { pts += close > sma200 ? 0.4 : -0.4; n++; }
    if (sma50 !== null && sma200 !== null) { pts += sma50 > sma200 ? 0.15 : -0.15; n++; }
    trend = n ? clamp(pts) : null;
  }
  c.trendStructure = trend;

  c.emaCross =
    ema12 !== null && ema26 !== null ? clamp((ema12 > ema26 ? 0.7 : -0.7) + (close > ema26 ? 0.3 : -0.3)) : null;

  c.rsiMomentum =
    rsi === null ? null : rsi > 75 ? clamp((rsi - 50) / 25 - 0.6) : clamp((rsi - 50) / 25);

  c.macdMomentum =
    macdHist === null ? null : clamp((macdHist > 0 ? 0.6 : -0.6) + (macdPrev !== null && macdHist > macdPrev ? 0.4 : macdPrev !== null ? -0.4 : 0));

  c.adxStrength =
    adx === null || trend === null ? null : clamp(((adx - 20) / 20) * (trend >= 0 ? 1 : -1) * 0.9);

  let volScore: number | null = null;
  if (vol5vs20 !== null) {
    volScore = vol5vs20 >= 1.5 ? 1 : vol5vs20 >= 1.2 ? 0.6 : vol5vs20 >= 0.9 ? 0.1 : vol5vs20 >= 0.6 ? -0.4 : -0.7;
    if (upDayShare20 !== null && volScore > 0) volScore = clamp(volScore * 0.8 + (upDayShare20 - 0.5) * 0.4);
  }
  c.volume = volScore;
  c.obv = obvSlope20 === null ? null : obvSlope20 > 0 ? 0.8 : obvSlope20 < 0 ? -0.8 : 0;

  const rs = relStrength63 ?? sectorRel63;
  c.relativeStrength = rs === null ? null : rs >= 5 ? 1 : rs >= 2 ? 0.6 : rs > 0 ? 0.3 : rs <= -5 ? -1 : rs <= -2 ? -0.6 : -0.3;

  c.breakoutProximity =
    distToHigh20Pct === null ? null : distToHigh20Pct >= -1 && (vol5vs20 ?? 0) >= 1.2 ? 1 : distToHigh20Pct >= -3 ? 0.5 : distToHigh20Pct >= -8 ? 0.1 : -0.3;

  c.prevBreakout = prevBreakout === "success" ? 0.6 : prevBreakout === "failure" ? -0.6 : 0;
  c.compression = rangeCompression === null ? null : rangeCompression < 0.7 ? 0.5 : rangeCompression > 1.2 ? -0.4 : 0;

  let wSum = 0;
  let acc = 0;
  for (const [k, w] of Object.entries(WEIGHTS)) {
    const v = c[k];
    if (v !== null && v !== undefined) {
      acc += v * w;
      wSum += w;
    }
  }
  const score = wSum > 0 ? clamp(acc / wSum) : null;

  return {
    close, sma20, sma50, sma200, ema12, ema26, rsi14: rsi, macdHist, adx14: adx,
    atr14: atr, atrPct, vol5vs20, obvSlope20, upDayShare20, distToHigh20Pct,
    rangeCompression, prevBreakout, relStrength63, sectorRel63, indexRegime: regime,
    gapDays60, limitLocks60, components: c, score, coverage: wSum,
  };
}

// ─── Calibration (the honesty gate) ─────────────────────────────────────────
// Pool every (score at t, outcome at t+h) event across symbols. Estimate a
// probability per score band from the CALIBRATION period only, then judge it
// on the later TEST period. `validated` is true only with enough events in
// both periods. No test sample → no percentage is ever shown as probability.

export type BandStat = {
  band: string;
  lo: number;
  hi: number;
  calibrationN: number;
  /** Empirical up-frequency in the calibration period (shrunk toward base). */
  calibrationRatePct: number | null;
  testN: number;
  testRatePct: number | null;
};

export type Calibration = {
  horizon: Horizon;
  validated: boolean;
  calibrationEvents: number;
  testEvents: number;
  calibrationFrom: string | null;
  calibrationTo: string | null;
  testFrom: string | null;
  testTo: string | null;
  baseRateCalibrationPct: number | null;
  baseRateTestPct: number | null;
  brierTest: number | null; // lower is better; 0.25 ≈ always predicting base rate
  directionalAccuracyTestPct: number | null;
  falsePositiveRateTestPct: number | null;
  bands: BandStat[];
};

export type BacktestEvent = { date: string; score: number; up: boolean };

export const SCORE_BANDS: Array<{ band: string; lo: number; hi: number }> = [
  { band: "very weak", lo: -1, hi: -0.5 },
  { band: "weak", lo: -0.5, hi: -0.25 },
  { band: "slightly weak", lo: -0.25, hi: -0.1 },
  { band: "neutral", lo: -0.1, hi: 0.1 },
  { band: "slightly strong", lo: 0.1, hi: 0.25 },
  { band: "strong", lo: 0.25, hi: 0.5 },
  { band: "very strong", lo: 0.5, hi: 1.01 },
];

export function bandOf(score: number): number {
  for (let i = 0; i < SCORE_BANDS.length; i++) {
    if (score >= SCORE_BANDS[i].lo && score < SCORE_BANDS[i].hi) return i;
  }
  return SCORE_BANDS.length - 1;
}

const MIN_CAL_EVENTS = 500;
const MIN_TEST_EVENTS = 200;
const SHRINK_PRIOR = 20; // pseudo-events at the base rate

export function calibrateBands(events: BacktestEvent[], horizon: Horizon, testStartDate: string): Calibration {
  const cal = events.filter((e) => e.date < testStartDate);
  const test = events.filter((e) => e.date >= testStartDate);
  const rate = (xs: BacktestEvent[]) => (xs.length ? (xs.filter((e) => e.up).length / xs.length) * 100 : null);
  const baseCal = rate(cal);
  const baseTest = rate(test);

  const bands: BandStat[] = SCORE_BANDS.map((b, i) => {
    const cb = cal.filter((e) => bandOf(e.score) === i);
    const tb = test.filter((e) => bandOf(e.score) === i);
    const shrunk =
      cb.length && baseCal !== null
        ? ((cb.filter((e) => e.up).length + (baseCal / 100) * SHRINK_PRIOR) / (cb.length + SHRINK_PRIOR)) * 100
        : null;
    return {
      band: b.band, lo: b.lo, hi: b.hi,
      calibrationN: cb.length, calibrationRatePct: shrunk,
      testN: tb.length, testRatePct: rate(tb),
    };
  });

  // Brier + directional accuracy on the TEST period, using calibration probs.
  let brier: number | null = null;
  let dirAcc: number | null = null;
  let fpr: number | null = null;
  if (test.length) {
    let bs = 0;
    let dn = 0;
    let correct = 0;
    let fp = 0;
    let neg = 0;
    for (const e of test) {
      const p = bands[bandOf(e.score)].calibrationRatePct;
      if (p !== null) bs += (p / 100 - (e.up ? 1 : 0)) ** 2;
      const predictedUp = e.score > 0;
      if (e.score !== 0) { dn++; if (predictedUp === e.up) correct++; }
      if (!e.up) { neg++; if (predictedUp) fp++; }
    }
    brier = bands.some((b) => b.calibrationRatePct !== null) ? bs / test.length : null;
    dirAcc = dn ? (correct / dn) * 100 : null;
    fpr = neg ? (fp / neg) * 100 : null;
  }

  const validated = cal.length >= MIN_CAL_EVENTS && test.length >= MIN_TEST_EVENTS;

  return {
    horizon,
    validated,
    calibrationEvents: cal.length,
    testEvents: test.length,
    calibrationFrom: cal.length ? cal[0].date : null,
    calibrationTo: cal.length ? cal[cal.length - 1].date : null,
    testFrom: test.length ? test[0].date : null,
    testTo: test.length ? test[test.length - 1].date : null,
    baseRateCalibrationPct: baseCal,
    baseRateTestPct: baseTest,
    brierTest: brier,
    directionalAccuracyTestPct: dirAcc,
    falsePositiveRateTestPct: fpr,
    bands,
  };
}

/** Probability for a live score: ONLY when validated; otherwise null. */
export function probabilityForScore(cal: Calibration, score: number): number | null {
  if (!cal.validated) return null;
  return cal.bands[bandOf(score)].calibrationRatePct;
}

/** Events for one symbol/horizon. Labels use future bars (evaluation only). */
export function eventsForSymbol(
  bars: Bar[],
  s: SeriesBundle,
  horizon: Horizon,
  opts: { index?: IndexContext; sectorMedian63?: number | null; fromIndex?: number },
): BacktestEvent[] {
  const out: BacktestEvent[] = [];
  const start = Math.max(MIN_BARS_FOR_FEATURES - 1, opts.fromIndex ?? 0);
  for (let t = start; t + horizon < bars.length; t++) {
    const f = featuresAt(bars, s, t, opts);
    if (f.score === null) continue;
    out.push({ date: bars[t].date, score: f.score, up: bars[t + horizon].close > bars[t].close });
  }
  return out;
}

/** Simple data-confidence tier from real bar count + completeness. */
export function dataConfidence(bars: number, completenessPct: number): "HIGH" | "MEDIUM" | "LOW" {
  if (bars >= CONFIDENCE_BARS.high && completenessPct >= 85) return "HIGH";
  if (bars >= CONFIDENCE_BARS.medium) return "MEDIUM";
  return "LOW";
}

export { median as _median };
