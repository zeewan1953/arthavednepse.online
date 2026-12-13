/**
 * Early BUY/SELL signals built on the existing chart indicator maths.
 *
 * Reuses: rsi, stochRsi, tma, sma (DMA = SMA displaced by 5), supertrend,
 * adx, atr, obv from ./indicators and ./indicators-extra2. No new engine,
 * no new data source. Every rule uses only bars up to index i, so a closed
 * bar never changes later (no look-ahead, no repaint). The last bar is
 * marked provisional by the caller only.
 *
 * Score (per side): a point for each of
 *   1. RSI turning up (buy) / down (sell) from low/high ground
 *   2. Stochastic RSI bullish / bearish crossover
 *   3. Price rejection at a recent swing low / high
 *   4. Short momentum positive (close vs close 3 back) and rising
 *   5. TMA_FAST (20) slope turning up / down
 *   6. Volume supporting (OBV rising / falling over 5 bars)
 *   7. Price-action reversal before Supertrend flips
 * Early signal needs score >= 4 plus at least one core vote.
 * Confirmed signal needs the same plus a trend vote: TMA/DMA position,
 * Supertrend direction, or a Supertrend flip on this bar.
 * Noise gates (both tiers): ADX < 12 blocks sideways chop unless a
 * Supertrend flip or TMA/DMA cross confirms; a huge rejection wick that
 * closes back inside the range also blocks. Signals alternate sides —
 * after a BUY the next signal must be a SELL and vice versa, and at
 * least 3 bars must pass between any two markers.
 */

import { adx, atr, bollinger, ema, obv, rsi, stochRsi, supertrend, type Bar } from "./indicators";
import { tma } from "./indicators-extra2";

export type EarlySignalSide = "BUY" | "SELL";
export type EarlySignal = {
  time: number;
  side: EarlySignalSide;
  tier: "early" | "confirmed";
  /** index into the bars array this signal belongs to */
  index: number;
};

const TMA_FAST = 20;
const DMA_PERIOD = 20;
const DMA_DISPLACEMENT = 5;
const RSI_PERIOD = 14;
const STOCH_RSI_FAST = 14;
const STOCH_RSI_SLOW = 14;
const STOCH_RSI_SIGNAL = 3;
const SUPERTREND_PERIOD = 10;
const SUPERTREND_MULT = 1.5;
const ADX_PERIOD = 14;
const ATR_PERIOD = 14;
const EARLY_MIN_SCORE = 4;
const CORE_MIN_VOTES = 1;
const MIN_GAP_BARS = 3;
const SIDEWAYS_ADX = 12;

// ─── Major swing structure (confirmed, non-repainting) ───────────────────
// A swing candidate at bar i is CONFIRMED only at bar i + RIGHT_BARS, when
// the right-side bars exist. Confirmation uses only data up to that bar, so
// a confirmed swing never moves or repaint later. Significance is
// ATR-adjusted: the reversal away from the swing must exceed the threshold.
export const SWING_LEFT = 5;
export const SWING_RIGHT = 2;
export const SWING_MIN_REVERSAL_ATR = 0.6;
const SWING_MIN_GAP = 5;

export type MajorSwing = { index: number; time: number; price: number; confirmedIndex: number };
export type Trendline = { a: MajorSwing; b: MajorSwing; slopePerBar: number };

export function majorSwings(bars: Bar[], atrV: Array<number | null>): { highs: MajorSwing[]; lows: MajorSwing[] } {
  const highs: MajorSwing[] = [];
  const lows: MajorSwing[] = [];
  const n = bars.length;
  for (let i = SWING_LEFT; i + SWING_RIGHT < n; i++) {
    const a = atrV[i];
    if (a == null || !(a > 0)) continue;
    // Candidate swing low: lowest low in [i-LEFT, i+RIGHT], strictly lowest.
    let isLo = true;
    for (let j = i - SWING_LEFT; j <= i + SWING_RIGHT; j++) {
      if (j === i) continue;
      if (bars[j].l < bars[i].l || (bars[j].l === bars[i].l && j < i)) { isLo = false; break; }
    }
    if (isLo) {
      const after = bars[i + SWING_RIGHT].c;
      if (after - bars[i].l >= SWING_MIN_REVERSAL_ATR * a) {
        if (!lows.length || i - lows[lows.length - 1].index >= SWING_MIN_GAP) {
          lows.push({ index: i, time: bars[i].t, price: bars[i].l, confirmedIndex: i + SWING_RIGHT });
        }
      }
    }
    let isHi = true;
    for (let j = i - SWING_LEFT; j <= i + SWING_RIGHT; j++) {
      if (j === i) continue;
      if (bars[j].h > bars[i].h || (bars[j].h === bars[i].h && j < i)) { isHi = false; break; }
    }
    if (isHi) {
      const after = bars[i + SWING_RIGHT].c;
      if (bars[i].h - after >= SWING_MIN_REVERSAL_ATR * a) {
        if (!highs.length || i - highs[highs.length - 1].index >= SWING_MIN_GAP) {
          highs.push({ index: i, time: bars[i].t, price: bars[i].h, confirmedIndex: i + SWING_RIGHT });
        }
      }
    }
  }
  return { highs, lows };
}

/** Two most recent confirmed swings -> one trendline (null if < 2 or flat/too steep). */
export function activeTrendline(swings: MajorSwing[], atrV: Array<number | null>): Trendline | null {
  const b = swings[swings.length - 1];
  const a = swings[swings.length - 2];
  if (!a || !b) return null;
  const span = b.index - a.index;
  if (span < 2) return null;
  const slope = (b.price - a.price) / span;
  const atrNow = atrV[b.confirmedIndex] ?? atrV[b.index];
  // Reject useless lines: slope magnitude beyond 1.5 ATR per bar is a spike, not structure.
  if (atrNow != null && atrNow > 0 && Math.abs(slope) > 1.5 * atrNow) return null;
  return { a, b, slopePerBar: slope };
}

/** Line price at bar index k (linear extension from the two anchors). */
export function trendlinePriceAt(line: Trendline, k: number): number {
  return line.a.price + line.slopePerBar * (k - line.a.index);
}

// ─── Trend-first classification (runs BEFORE any BUY/SELL decision) ─────
// Evidence: EMA 9/21/50/200 stack + slope, confirmed HH/HL/LH/LL structure,
// ADX regime, TMA slope, Supertrend direction. No single crossover decides.
// Output is one of 6 classes; the signal gates below use it directly:
//   strong/weak bullish  -> BUY on pullback+recovery; SELL only confirmed reversal
//   strong/weak bearish  -> SELL/EXIT on bounce+rejection; BUY only confirmed reversal
//   sideways             -> BUY only near support, SELL only near resistance
//   potential reversal   -> early signals allowed, tier stays "early"
export type TrendClass =
  | "strongBullish" | "weakBullish" | "sideways"
  | "weakBearish" | "strongBearish" | "potentialReversal";

export function classifyTrend(
  bars: Bar[],
  i: number,
  reads: { ema9: number | null; ema21: number | null; ema50: number | null; ema200: number | null; adx: number | null; tmaSlope: number; stDir: number | null; swings: { highs: MajorSwing[]; lows: MajorSwing[] } },
): TrendClass {
  const { ema9, ema21, ema50, ema200, adx, tmaSlope, stDir, swings } = reads;
  const b = bars[i];
  let bull = 0, bear = 0;
  if (ema21 != null && ema50 != null) { if (ema21 > ema50) bull++; else if (ema21 < ema50) bear++; }
  if (ema50 != null && ema200 != null) { if (ema50 > ema200) bull++; else if (ema50 < ema200) bear++; }
  if (ema9 != null && b.c > ema9) bull++; else if (ema9 != null && b.c < ema9) bear++;
  if (ema200 != null) { if (b.c > ema200) bull++; else if (b.c < ema200) bear++; }
  if (tmaSlope > 0) bull++; else if (tmaSlope < 0) bear++;
  if (stDir === 1) bull++; else if (stDir === -1) bear++;
  // Structure from confirmed swings known by bar i (HH/HL vs LH/LL).
  const knownH = swings.highs.filter((s) => s.confirmedIndex <= i);
  const knownL = swings.lows.filter((s) => s.confirmedIndex <= i);
  const h2 = knownH[knownH.length - 1], h1 = knownH[knownH.length - 2];
  const l2 = knownL[knownL.length - 1], l1 = knownL[knownL.length - 2];
  if (h1 && h2) { if (h2.price > h1.price) bull++; else if (h2.price < h1.price) bear++; }
  if (l1 && l2) { if (l2.price > l1.price) bull++; else if (l2.price < l1.price) bear++; }
  const net = bull - bear;
  const strong = adx != null && adx >= 25;
  // Early reversal: structure flipped against the EMA stack but ADX is low.
  const structUp = !!(h1 && h2 && l1 && l2 && h2.price > h1.price && l2.price > l1.price);
  const structDn = !!(h1 && h2 && l1 && l2 && h2.price < h1.price && l2.price < l1.price);
  if ((structUp && ema50 != null && b.c < ema50) || (structDn && ema50 != null && b.c > ema50)) return "potentialReversal";
  if (adx != null && adx < SIDEWAYS_ADX && Math.abs(net) <= 1) return "sideways";
  if (net >= 3) return strong ? "strongBullish" : "weakBullish";
  if (net <= -3) return strong ? "strongBearish" : "weakBearish";
  if (net > 0) return "weakBullish";
  if (net < 0) return "weakBearish";
  return "sideways";
}

function smaValues(values: number[], period: number): Array<number | null> {
  const out: Array<number | null> = values.map(() => null);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

function byTime(bars: Bar[], pts: Array<{ time: number; value: number }>): Array<number | null> {
  const out: Array<number | null> = bars.map(() => null);
  const m = new Map(pts.map((p) => [p.time, p.value]));
  bars.forEach((b, i) => { const v = m.get(b.t); if (v != null) out[i] = v; });
  return out;
}

function dmaValues(closes: number[]): Array<number | null> {
  const smaSer = smaValues(closes, DMA_PERIOD);
  return smaSer.map((_, i) => {
    const j = i - DMA_DISPLACEMENT;
    return j >= 0 ? smaSer[j] : null;
  });
}

function swingLow(bars: Bar[], i: number, lookback = 5): boolean {
  const lo = bars[i].l;
  for (let j = Math.max(1, i - lookback); j < i; j++) if (bars[j].l < lo) return false;
  return true;
}
function swingHigh(bars: Bar[], i: number, lookback = 5): boolean {
  const hi = bars[i].h;
  for (let j = Math.max(1, i - lookback); j < i; j++) if (bars[j].h > hi) return false;
  return true;
}

export function earlyBuySellSignals(bars: Bar[]): EarlySignal[] {
  const n = bars.length;
  if (n < 60) return [];
  const closes = bars.map((b) => b.c);

  const rsiV = byTime(bars, rsi(bars, RSI_PERIOD));
  const stochV = byTime(bars, stochRsi(bars, STOCH_RSI_FAST, STOCH_RSI_SLOW));
  // Smooth the stochRSI raw line with a 3-bar SMA for the signal line.
  const stochSig: Array<number | null> = stochV.map((_, i) => {
    if (i < STOCH_RSI_SIGNAL - 1) return null;
    let s = 0;
    for (let j = i - STOCH_RSI_SIGNAL + 1; j <= i; j++) {
      const v = stochV[j];
      if (v == null) return null;
      s += v;
    }
    return s / STOCH_RSI_SIGNAL;
  });
  const tmaFast = byTime(bars, tma(bars, TMA_FAST));
  const tmaSlow = byTime(bars, tma(bars, 50));
  const dma = dmaValues(closes);
  const st15 = supertrend(bars, SUPERTREND_PERIOD, SUPERTREND_MULT);
  const st20 = supertrend(bars, SUPERTREND_PERIOD, 2.0);
  const stDir15 = byTime(bars, stDirSeries(bars, st15));
  const stDir20 = byTime(bars, stDirSeries(bars, st20));
  const adxV = byTime(bars, adx(bars, ADX_PERIOD).adx);
  const atrV = byTime(bars, atr(bars, ATR_PERIOD));
  const obvV = byTime(bars, obv(bars));
  const ema9V = byTime(bars, ema(bars, 9));
  const ema21V = byTime(bars, ema(bars, 21));
  const ema50V = byTime(bars, ema(bars, 50));
  const ema200V = byTime(bars, ema(bars, 200));
  const volAvg = smaValues(bars.map((b) => b.v), 20);
  // Bollinger (internal evidence only, never drawn by this indicator).
  const bb = bollinger(bars, 20, 2);
  const bbUpper = byTime(bars, bb.upper);
  const bbLower = byTime(bars, bb.lower);
  const bbBasis = byTime(bars, bb.basis);
  const hasVol = bars.some((b) => b.v > 0);
  // Confirmed major swings + active trendlines (prefix-stable: a swing is
  // known only from its confirmedIndex onward).
  const swings = majorSwings(bars, atrV);
  const supLine = activeTrendline(swings.lows, atrV);
  const resLine = activeTrendline(swings.highs, atrV);
  const swingLowIdx = new Set(swings.lows.map((s) => s.index));
  const swingHighIdx = new Set(swings.highs.map((s) => s.index));
  const swingsKnownAt = (i: number, list: MajorSwing[]) => list.filter((s) => s.confirmedIndex <= i);

  const out: EarlySignal[] = [];
  let lastSide: EarlySignalSide | null = null;
  let lastIndex = -Infinity;

  for (let i = 1; i < n; i++) {
    if (i - lastIndex < MIN_GAP_BARS) continue;
    const b = bars[i];
    const prev = bars[i - 1];

    // ── shared reads (bar i and i-1 only) ──────────────────────────────
    const rsiNow = rsiV[i], rsiPrev = rsiV[i - 1];
    const stNow = stochV[i], stPrev = stochV[i - 1];
    const ssNow = stochSig[i], ssPrev = stochSig[i - 1];
    const tmaNow = tmaFast[i], tmaPrev = tmaFast[i - 1];
    const atrNow = atrV[i];

    const stochCrossUp = stNow != null && stPrev != null && ssNow != null && ssPrev != null && stPrev <= ssPrev && stNow > ssNow;
    const stochCrossDn = stNow != null && stPrev != null && ssNow != null && ssPrev != null && stPrev >= ssPrev && stNow < ssNow;

    const rsiTurnUp = rsiNow != null && rsiPrev != null && rsiNow > rsiPrev && rsiPrev < 45;
    const rsiTurnDn = rsiNow != null && rsiPrev != null && rsiNow < rsiPrev && rsiPrev > 55;

    const momUp = i >= 3 && b.c > bars[i - 3].c && b.c >= prev.c;
    const momDn = i >= 3 && b.c < bars[i - 3].c && b.c <= prev.c;

    const tmaSlopeUp = tmaNow != null && tmaPrev != null && tmaNow > tmaPrev;
    const tmaSlopeDn = tmaNow != null && tmaPrev != null && tmaNow < tmaPrev;

    const obvNow = obvV[i], obv5 = i >= 5 ? obvV[i - 5] : null;
    const obvUp = obvNow != null && obv5 != null && obvNow > obv5;
    const obvDn = obvNow != null && obv5 != null && obvNow < obv5;
    const volMed = i >= 1 && volAvg[i] != null && b.v >= (volAvg[i] ?? 0);
    const volSell = i >= 1 && volAvg[i] != null && b.v >= (volAvg[i] ?? 0);

    // rejection at swing: long lower wick + close back above the low area
    const range = b.h - b.l;
    const lowerWick = range > 0 ? (Math.min(b.o, b.c) - b.l) / range : 0;
    const upperWick = range > 0 ? (b.h - Math.max(b.o, b.c)) / range : 0;
    const rejectLow = swingLow(bars, i) && lowerWick >= 0.35 && b.c > b.l + range * 0.5;
    const rejectHigh = swingHigh(bars, i) && upperWick >= 0.35 && b.c < b.h - range * 0.5;

    // ── Bollinger + trendline evidence (closed-bar reads only) ──────────
    const bbU = bbUpper[i], bbL = bbLower[i], bbM = bbBasis[i];
    const bbWidthOk = bbU != null && bbL != null && bbU > bbL;
    const pctB = bbWidthOk ? (b.c - bbL!) / (bbU! - bbL!) : null;
    const bbNearLow = pctB != null && pctB <= 0.15;
    const bbNearHigh = pctB != null && pctB >= 0.85;
    const bbRecoverBuy = bbNearLow && b.c > prev.c && (lowerWick >= 0.3 || b.c > (bbM ?? Infinity));
    const bbRejectSell = bbNearHigh && b.c < prev.c && (upperWick >= 0.3 || b.c < (bbM ?? -Infinity));
    // Trendline proximity/touch at THIS bar, using only swings confirmed by now.
    const supNow = (() => {
      const known = swingsKnownAt(i, swings.lows);
      const line = activeTrendline(known, atrV);
      if (!line || atrNow == null || !(atrNow > 0)) return false;
      const lp = trendlinePriceAt(line, i);
      return Math.abs(b.l - lp) <= 0.35 * atrNow && b.c >= lp;
    })();
    const resNow = (() => {
      const known = swingsKnownAt(i, swings.highs);
      const line = activeTrendline(known, atrV);
      if (!line || atrNow == null || !(atrNow > 0)) return false;
      const lp = trendlinePriceAt(line, i);
      return Math.abs(b.h - lp) <= 0.35 * atrNow && b.c <= lp;
    })();
    const supBroken = (() => {
      const known = swingsKnownAt(i, swings.lows);
      const line = activeTrendline(known, atrV);
      if (!line || atrNow == null || !(atrNow > 0)) return false;
      return b.c < trendlinePriceAt(line, i) - 0.25 * atrNow;
    })();
    const resBroken = (() => {
      const known = swingsKnownAt(i, swings.highs);
      const line = activeTrendline(known, atrV);
      if (!line || atrNow == null || !(atrNow > 0)) return false;
      return b.c > trendlinePriceAt(line, i) + 0.25 * atrNow;
    })();
    void supLine; void resLine;

    // supertrend flip on this bar (1.5 mult; 2.0 must agree or be neutral)
    const st15Now = stDir15[i], st15Prev = stDir15[i - 1];
    const st20Now = stDir20[i];
    const stFlipUp = st15Now === 1 && st15Prev === -1 && (st20Now == null || st20Now >= 0);
    const stFlipDn = st15Now === -1 && st15Prev === 1 && (st20Now == null || st20Now <= 0);
    const stUpBefore = st15Prev === 1 || st20Now === 1;
    const stDnBefore = st15Prev === -1 || st20Now === -1;

    // price action reversal before the supertrend flips
    const paRevUp = b.c > prev.h && (rsiTurnUp || stochCrossUp);
    const paRevDn = b.c < prev.l && (rsiTurnDn || stochCrossDn);

    // TMA/DMA position (DMA displaced SMA vs TMA)
    const dmaNow = dma[i], tmaSlowNow = tmaSlow[i];
    const dmaAboveTma = dmaNow != null && tmaNow != null && dmaNow > tmaNow;
    const dmaBelowTma = dmaNow != null && tmaNow != null && dmaNow < tmaNow;
    void tmaSlowNow;
    const prevDma = dma[i - 1] ?? null;
    const dmaCrossUp = dmaNow != null && prevDma != null && tmaNow != null && tmaPrev != null && prevDma <= tmaPrev && dmaNow > tmaNow;
    const dmaCrossDn = dmaNow != null && prevDma != null && tmaNow != null && tmaPrev != null && prevDma >= tmaPrev && dmaNow < tmaNow;

    // weak candle / abnormal wick gate: a bar whose body is tiny vs ATR and
    // wick dominates both sides is noise
    const bodyPct = atrNow != null && atrNow > 0 ? Math.abs(b.c - b.o) / atrNow : 1;
    const noisyBar = range > 0 && atrNow != null && atrNow > 0 && range > 1.6 * atrNow && bodyPct < 0.12;

    const adxNow = adxV[i];
    const sideways = adxNow != null && adxNow < SIDEWAYS_ADX;

    // ── STEP 1: TREND FIRST (before any BUY/SELL score is trusted) ─────
    const trend: TrendClass = classifyTrend(bars, i, {
      ema9: ema9V[i], ema21: ema21V[i], ema50: ema50V[i], ema200: ema200V[i],
      adx: adxNow,
      tmaSlope: tmaNow != null && tmaPrev != null ? Math.sign(tmaNow - tmaPrev) : 0,
      stDir: st15Now,
      swings,
    });
    const trendBull = trend === "strongBullish" || trend === "weakBullish";
    const trendBear = trend === "strongBearish" || trend === "weakBearish";
    const trendSide = trend === "sideways";
    const trendRev = trend === "potentialReversal";
    void trendBull;

    // ── BUY score (weighted groups: structure, extremes, price action,
    //    momentum, participation — correlated reads counted once) ───────
    let buy = 0;
    if (rsiTurnUp || stochCrossUp) buy++;                     // momentum group
    if (rejectLow) buy++;                                     // price action
    if (momUp) buy++;                                         // momentum confirmed
    if (tmaSlopeUp) buy++;                                    // context
    if (hasVol && obvUp && volMed) buy++;                     // participation
    if (paRevUp && stDnBefore) buy++;                         // reversal before trend flip
    if (bbRecoverBuy) buy++;                                  // Bollinger extreme + recovery
    if (supNow) buy++;                                        // support touch/bounce
    if (swingLowIdx.has(Math.max(0, i - SWING_RIGHT)) && b.c > prev.c) buy++; // confirmed swing low just formed
    const buyCore = (rsiTurnUp || stochCrossUp || rejectLow || bbRecoverBuy || (swingLowIdx.has(Math.max(0, i - SWING_RIGHT)) && b.c > prev.c));
    const buyTrend = dmaAboveTma || st15Now === 1 || dmaCrossUp || stFlipUp;

    // ── SELL score ──────────────────────────────────────────────────────
    let sell = 0;
    if (rsiTurnDn || stochCrossDn) sell++;
    if (rejectHigh) sell++;
    if (momDn) sell++;
    if (tmaSlopeDn) sell++;
    if (hasVol && obvDn && volSell) sell++;
    if (paRevDn && stUpBefore) sell++;
    if (bbRejectSell) sell++;
    if (resNow) sell++;
    if (swingHighIdx.has(Math.max(0, i - SWING_RIGHT)) && b.c < prev.c) sell++;
    const sellCore = (rsiTurnDn || stochCrossDn || rejectHigh || bbRejectSell || (swingHighIdx.has(Math.max(0, i - SWING_RIGHT)) && b.c < prev.c));
    const sellTrend = dmaBelowTma || st15Now === -1 || dmaCrossDn || stFlipDn;

    const strongFlip = stFlipUp || stFlipDn || dmaCrossUp || dmaCrossDn;

    // ── STEP 2: TREND-BASED DECISION (trend gates the scores) ──────────
    // Bearish: ordinary BUY blocked. Only a confirmed bullish reversal
    // (Supertrend/DMA flip up, or a just-confirmed major swing low with
    // momentum) may BUY. RSI/Bollinger alone never overrides the trend.
    // Bullish: ordinary SELL blocked. Only a confirmed bearish reversal
    // (flip down, or just-confirmed major swing high with weakness) may SELL.
    // Sideways: mid-range blocked — BUY needs support contact or a swing-
    // low rejection; SELL needs resistance contact or a swing-high rejection.
    // Potential reversal: early signals allowed either way (tier stays early).
    const revUpOk = stFlipUp || dmaCrossUp || (swingLowIdx.has(Math.max(0, i - SWING_RIGHT)) && b.c > prev.c);
    const revDnOk = stFlipDn || dmaCrossDn || (swingHighIdx.has(Math.max(0, i - SWING_RIGHT)) && b.c < prev.c);
    const buyBase = buy >= EARLY_MIN_SCORE && buyCore && !noisyBar && !(sideways && !strongFlip && !supNow) && lastSide !== "BUY" && !supBroken;
    const sellBase = sell >= EARLY_MIN_SCORE && sellCore && !noisyBar && !(sideways && !strongFlip && !resNow) && lastSide !== "SELL" && !resBroken;
    const buyEdge = buyBase && !(trendBear && !revUpOk) && !(trendSide && !supNow && !rejectLow);
    const sellEdge = sellBase && !(trendBull && !revDnOk) && !(trendSide && !resNow && !rejectHigh);

    if (buyEdge && (!sellEdge || buy >= sell)) {
      out.push({ time: b.t, side: "BUY", tier: buyTrend ? "confirmed" : "early", index: i });
      lastSide = "BUY"; lastIndex = i;
    } else if (sellEdge) {
      out.push({ time: b.t, side: "SELL", tier: sellTrend ? "confirmed" : "early", index: i });
      lastSide = "SELL"; lastIndex = i;
    }
  }
  return out;
}

function stDirSeries(bars: Bar[], st: { up: Array<{ time: number }>; down: Array<{ time: number }> }) {
  const upSet = new Set(st.up.map((p) => p.time));
  const dnSet = new Set(st.down.map((p) => p.time));
  return bars.map((b) => ({
    time: b.t,
    value: upSet.has(b.t) ? 1 : dnSet.has(b.t) ? -1 : 0,
  })).filter((p) => p.value !== 0);
}

/**
 * Active support/resistance trendlines for the chart, from the two most
 * recent confirmed major swings. Computed from the full series (confirmed
 * swings are prefix-stable, so the anchors for the "now" view match what
 * was known at each bar). Extension runs to the last bar; the chart draws
 * the segment and extends it visually to the right edge.
 */
export function smartReversalTrendlines(bars: Bar[]): { support: Trendline | null; resistance: Trendline | null } {
  if (bars.length < 60) return { support: null, resistance: null };
  const atrV = byTime(bars, atr(bars, ATR_PERIOD));
  const swings = majorSwings(bars, atrV);
  // Only swings confirmed by the last bar count as active.
  const last = bars.length - 1;
  const lows = swings.lows.filter((s) => s.confirmedIndex <= last);
  const highs = swings.highs.filter((s) => s.confirmedIndex <= last);
  return { support: activeTrendline(lows, atrV), resistance: activeTrendline(highs, atrV) };
}
