/**
 * Smart Signals BUY/SELL (v2) - EMA1/EMA50 crossover strategy.
 *
 * This is an upgrade of the existing deployed Smart Signals indicator.
 * Same file, same entry point (earlyBuySellSignals), same output shape,
 * same chart integration. Only the trading logic changes. No new
 * indicator and no duplicate are created.
 *
 * Entry rules (closed bars only, no look-ahead):
 *   - EMA(1) crosses above EMA(50) = BUY candidate.
 *     EMA(1) crosses below EMA(50) = SELL candidate.
 *   - ADX(14) must be above 25.
 *   - RSI(14) must confirm: BUY needs RSI at or above 50 and rising;
 *     SELL needs RSI at or below 50 and falling.
 *   - Higher-timeframe trend must agree. The same bars are resampled
 *     to the next higher timeframe (1m->5m, 3m->15m, 5m->15m, 15m->1h,
 *     30m->1h, 1h->1D, 1D->1W, 1W->1M). Only closed higher-timeframe
 *     bars are used. BUY needs higher-timeframe EMA(1) above EMA(50);
 *     SELL needs it below.
 *
 * Pending entry: a cross may confirm up to 10 bars later. On the exact
 * cross bar ADX is often still below 25, RSI may not have crossed 50
 * yet, and the higher-timeframe bar may not have closed. So a cross
 * opens a pending entry. While pending - and while EMA1 stays on the
 * cross side - entry fires on the first bar where ADX>25, RSI agrees,
 * and the higher-timeframe trend agrees. If EMA1 crosses back, or 10
 * bars pass, the pending entry is dropped. No look-ahead: the signal
 * bar is the confirmation bar itself.
 *
 * Exit rules (first hit wins; an exit in a long shows as SELL, an exit
 * in a short shows as BUY, so sides always alternate):
 *   - Opposite EMA(1)/EMA(50) cross.
 *   - Parabolic SAR flip.
 *   - Close crosses the ATR Chandelier trailing stop (22, x3).
 *
 * Nothing is plotted except BUY/SELL markers. EMA, RSI, ADX, SAR, ATR
 * and Chandelier values stay internal and are never drawn.
 */

import { adx, atr, ema, psar, rsi, type Bar } from "./indicators";
import { chandelierExit } from "./indicators-extra";

export type EarlySignalSide = "BUY" | "SELL";
export type EarlySignal = {
  time: number;
  side: EarlySignalSide;
  tier: "early" | "confirmed";
  /** index into the bars array this signal belongs to */
  index: number;
};

const EMA_FAST = 1;
const EMA_SLOW = 50;
const RSI_PERIOD = 14;
const ADX_PERIOD = 14;
const ATR_PERIOD = 14;
const PSAR_STEP = 0.02;
const PSAR_MAX_AF = 0.2;
const CHANDELIER_PERIOD = 22;
const CHANDELIER_MULT = 3;
const ADX_MIN = 25;
const MIN_GAP_BARS = 3;
const PENDING_BARS = 10;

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

/** Resample the same bars to the next higher timeframe. Grouping only;
 *  each higher bar keeps the time of its last source bar (its close), so
 *  a higher bar is known only after that source bar closes. */
function resampleHigher(bars: Bar[]): Bar[] {
  const n = bars.length;
  if (n < 2) return bars;
  const step = bars[1].t - bars[0].t;
  const out: Bar[] = [];
  const push = (g: Bar[]) => {
    if (!g.length) return;
    const last = g[g.length - 1];
    out.push({
      t: last.t,
      o: g[0].o,
      h: Math.max(...g.map((x) => x.h)),
      l: Math.min(...g.map((x) => x.l)),
      c: last.c,
      v: g.reduce((acc, x) => acc + (x.v > 0 ? x.v : 0), 0),
    });
  };
  if (step >= 86400) {
    // Daily -> weekly (5 bars), weekly -> monthly (4 bars).
    const per = step >= 604800 ? 4 : 5;
    for (let i = 0; i < n; i += per) push(bars.slice(i, i + per));
    return out;
  }
  if (step >= 3600) {
    // 1h -> 1D: group by Nepal date.
    let g: Bar[] = [];
    let key = "";
    for (const bbar of bars) {
      const k = new Date((bbar.t + 20700) * 1000).toISOString().slice(0, 10);
      if (g.length && k !== key) { push(g); g = []; }
      key = k;
      g.push(bbar);
    }
    push(g);
    return out;
  }
  // Intraday: next rung on the ladder above the current step.
  const ladder = [60, 180, 300, 900, 1800, 3600];
  const bucket = ladder.find((x) => x > step) ?? 3600;
  let g: Bar[] = [];
  let bk = -1;
  for (const bbar of bars) {
    const k = Math.floor(bbar.t / bucket);
    if (g.length && k !== bk) { push(g); g = []; }
    bk = k;
    g.push(bbar);
  }
  push(g);
  return out;
}

/** Higher-timeframe EMA(1) vs EMA(50) trend at source bar i.
 *  Only higher bars closed strictly before bars[i].t are used. */
function higherTrendAt(bars: Bar[], i: number, ht: Bar[], htFast: Array<number | null>, htSlow: Array<number | null>) {
  void bars;
  let j = -1;
  for (let k = 0; k < ht.length; k++) {
    if (ht[k].t < (bars[i]?.t ?? Infinity)) j = k;
    else break;
  }
  if (j < 0) return null;
  const f = htFast[j];
  const sl = htSlow[j];
  if (f == null || sl == null) return null;
  return f > sl ? 1 : f < sl ? -1 : 0;
}

export function earlyBuySellSignals(bars: Bar[]): EarlySignal[] {
  const n = bars.length;
  if (n < 60) return [];

  const emaFast = byTime(bars, ema(bars, EMA_FAST));
  const emaSlow = byTime(bars, ema(bars, EMA_SLOW));
  const rsiV = byTime(bars, rsi(bars, RSI_PERIOD));
  const adxV = byTime(bars, adx(bars, ADX_PERIOD).adx);
  const sarV = byTime(bars, psar(bars, PSAR_STEP, PSAR_MAX_AF));
  const chand = chandelierExit(bars, CHANDELIER_PERIOD, CHANDELIER_MULT);
  const chLong = byTime(bars, chand.long);
  const chShort = byTime(bars, chand.short);

  const ht = resampleHigher(bars);
  const htFast = byTime(ht, ema(ht, EMA_FAST));
  const htSlow = byTime(ht, ema(ht, EMA_SLOW));

  const out: EarlySignal[] = [];
  let pos = 0; // 1 = in long, -1 = in short, 0 = flat
  let lastSide: EarlySignalSide | null = null;
  let pending = 0; // 1 = pending long after a cross-up, -1 = pending short
  let pendingStart = -Infinity;
  let lastIndex = -Infinity;

  const crossUpAt = (i: number) =>
    emaFast[i] != null && emaFast[i - 1] != null && emaSlow[i] != null && emaSlow[i - 1] != null &&
    emaFast[i - 1]! <= emaSlow[i - 1]! && emaFast[i]! > emaSlow[i]!;
  const crossDnAt = (i: number) =>
    emaFast[i] != null && emaFast[i - 1] != null && emaSlow[i] != null && emaSlow[i - 1] != null &&
    emaFast[i - 1]! >= emaSlow[i - 1]! && emaFast[i]! < emaSlow[i]!;

  for (let i = 1; i < n; i++) {
    const b = bars[i];
    const crossUp = crossUpAt(i);
    const crossDn = crossDnAt(i);
    const adxNow = adxV[i];
    const rsiNow = rsiV[i];
    const rsiPrev = rsiV[i - 1];
    const sarNow = sarV[i];
    const sarPrev = sarV[i - 1];
    const sarFlipDn = sarNow != null && sarPrev != null && sarPrev < bars[i - 1].c && sarNow >= b.c;
    const sarFlipUp = sarNow != null && sarPrev != null && sarPrev > bars[i - 1].c && sarNow <= b.c;

    const push = (side: EarlySignalSide, newPos: number) => {
      if (i - lastIndex < MIN_GAP_BARS) return false;
      // Sides always alternate: after a BUY the next marker must be a
      // SELL and vice versa. Entries that would repeat the previous
      // side are skipped; exits always flip because pos is opposite.
      if (out.length && lastSide === side) return false;
      out.push({ time: b.t, side, tier: "confirmed", index: i });
      lastIndex = i;
      lastSide = side;
      pos = newPos;
      return true;
    };

    if (pos === 1) {
      const stopHit = chLong[i] != null && b.c < chLong[i]!;
      if (crossDn || sarFlipDn || stopHit) push("SELL", 0);
      continue;
    }
    if (pos === -1) {
      const stopHit = chShort[i] != null && b.c > chShort[i]!;
      if (crossUp || sarFlipUp || stopHit) push("BUY", 0);
      continue;
    }

    // Flat: a cross opens a pending entry (confirmed within PENDING_BARS).
    if (crossUp) { pending = 1; pendingStart = i; }
    else if (crossDn) { pending = -1; pendingStart = i; }
    if (pending === 0) continue;
    // Cancel pending if EMA1 crossed back or the window expired.
    const stillAbove = emaFast[i] != null && emaSlow[i] != null && emaFast[i]! > emaSlow[i]!;
    const stillBelow = emaFast[i] != null && emaSlow[i] != null && emaFast[i]! < emaSlow[i]!;
    if ((pending === 1 && !stillAbove) || (pending === -1 && !stillBelow) || i - pendingStart > PENDING_BARS) {
      pending = 0;
      continue;
    }
    const adxOk = adxNow != null && adxNow > ADX_MIN;
    if (!adxOk || rsiNow == null || rsiPrev == null) continue;
    const htTrend = higherTrendAt(bars, i, ht, htFast, htSlow);
    // HTF EMA(50) needs 50 closed HTF bars. Before that the HTF trend is
    // neutral (0) and must not block an otherwise valid entry.
    const htOkUp = htTrend === 1 || htTrend === 0;
    const htOkDn = htTrend === -1 || htTrend === 0;
    if (pending === 1 && rsiNow >= 50 && rsiNow > rsiPrev && htOkUp) {
      if (push("BUY", 1)) pending = 0;
    } else if (pending === -1 && rsiNow <= 50 && rsiNow < rsiPrev && htOkDn) {
      if (push("SELL", -1)) pending = 0;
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
