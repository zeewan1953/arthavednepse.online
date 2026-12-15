/**
 * Smart Signals BUY/SELL - DMA/TMA crossover strategy.
 *
 * Same file, same entry point (earlyBuySellSignals), same output shape,
 * same chart integration. Only the signal logic changes.
 *
 * Rules (closed bars only, no look-ahead):
 *   - BUY: DMA crosses above TMA(20). DMA is the existing DMA formula:
 *     SMA(20) displaced by 5 bars. The crossover alone creates BUY.
 *     No RSI, ADX, volume or higher-timeframe filter is used.
 *   - Trade tracking / exit: after a BUY, the trade exits with SELL on
 *     the first of:
 *       - Supertrend(10, 2) flips bearish, or
 *       - Parabolic SAR flips bullish to bearish.
 *     Supertrend and PSAR never create a BUY and never create a SELL
 *     while flat. SELL is only an exit after a BUY.
 *   - No short entry. After SELL the system waits for the next DMA
 *     crossover above TMA on a later bar.
 *   - Sides always alternate (BUY, SELL, BUY, ...), one signal per bar,
 *     minimum 3 bars between signals. No repaint: every value uses
 *     only bars up to the signal bar.
 *
 * Nothing is plotted except BUY/SELL markers. TMA, DMA, Supertrend and
 * PSAR values stay internal and are never drawn by this indicator.
 */

import { atr, psar, supertrend, type Bar } from "./indicators";
import { tma } from "./indicators-extra2";

export type EarlySignalSide = "BUY" | "SELL";
export type EarlySignal = {
  time: number;
  side: EarlySignalSide;
  tier: "early" | "confirmed";
  /** index into the bars array this signal belongs to */
  index: number;
};

// Existing DMA parameters (unchanged): SMA(20) displaced by 5 bars.
const DMA_PERIOD = 20;
const DMA_DISPLACEMENT = 5;
const TMA_PERIOD = 20;
const SUPERTREND_PERIOD = 10;
const SUPERTREND_MULT = 2;
const PSAR_STEP = 0.02;
const PSAR_MAX_AF = 0.2;
const ATR_PERIOD = 14;
const ADX_MIN = 25;
const MIN_GAP_BARS = 3;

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

// ─── Trend-first classification (chart trendlines only; does not gate signals) ─────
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
  if (adx != null && adx < ADX_MIN && Math.abs(net) <= 1) return "sideways";
  if (net >= 3) return strong ? "strongBullish" : "weakBullish";
  if (net <= -3) return strong ? "strongBearish" : "weakBearish";
  if (net > 0) return "weakBullish";
  if (net < 0) return "weakBearish";
  return "sideways";
}

function byTime(bars: Bar[], pts: Array<{ time: number; value: number }>): Array<number | null> {
  const out: Array<number | null> = bars.map(() => null);
  const m = new Map(pts.map((p) => [p.time, p.value]));
  bars.forEach((b, i) => { const v = m.get(b.t); if (v != null) out[i] = v; });
  return out;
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

/** Existing DMA: SMA(20) displaced by 5 bars (value at i-5 shown at i). */
function dmaValues(closes: number[]): Array<number | null> {
  const smaSer = smaValues(closes, DMA_PERIOD);
  return smaSer.map((_, i) => {
    const j = i - DMA_DISPLACEMENT;
    return j >= 0 ? smaSer[j] : null;
  });
}

export function earlyBuySellSignals(bars: Bar[]): EarlySignal[] {
  const n = bars.length;
  if (n < 60) return [];

  const closes = bars.map((b) => b.c);
  const dma = dmaValues(closes);
  const tmaFast = byTime(bars, tma(bars, TMA_PERIOD));
  const sarV = byTime(bars, psar(bars, PSAR_STEP, PSAR_MAX_AF));

  // Supertrend(10, 2) direction per bar: 1 = bullish (up band), -1 = bearish.
  const st = supertrend(bars, SUPERTREND_PERIOD, SUPERTREND_MULT);
  const stUpTimes = new Set(st.up.map((p) => p.time));
  const stDnTimes = new Set(st.down.map((p) => p.time));
  const stDir: Array<number | null> = bars.map((b) =>
    stUpTimes.has(b.t) ? 1 : stDnTimes.has(b.t) ? -1 : null,
  );

  const out: EarlySignal[] = [];
  let inLong = false;
  let lastSide: EarlySignalSide | null = null;
  let lastIndex = -Infinity;

  const push = (side: EarlySignalSide, i: number) => {
    if (i - lastIndex < MIN_GAP_BARS) return false;
    if (out.length && lastSide === side) return false;
    out.push({ time: bars[i].t, side, tier: "confirmed", index: i });
    lastIndex = i;
    lastSide = side;
    return true;
  };

  for (let i = 1; i < n; i++) {
    const b = bars[i];
    const dmaNow = dma[i];
    const dmaPrev = dma[i - 1];
    const tmaNow = tmaFast[i];
    const tmaPrev = tmaFast[i - 1];
    const dmaCrossUp =
      dmaNow != null && dmaPrev != null && tmaNow != null && tmaPrev != null &&
      dmaPrev <= tmaPrev && dmaNow > tmaNow;

    const sarNow = sarV[i];
    const sarPrev = sarV[i - 1];
    const sarFlipDn =
      sarNow != null && sarPrev != null && sarPrev < bars[i - 1].c && sarNow >= b.c;

    const stNow = stDir[i];
    const stPrev = stDir[i - 1];
    const stFlipDn = stNow === -1 && stPrev === 1;

    if (inLong) {
      // Exit only: Supertrend bearish flip OR PSAR bearish flip.
      if (stFlipDn || sarFlipDn) {
        if (push("SELL", i)) inLong = false;
      }
      continue;
    }

    // Flat: only a DMA/TMA bullish crossover creates BUY.
    if (dmaCrossUp) {
      if (push("BUY", i)) inLong = true;
    }
  }
  return out;
}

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
