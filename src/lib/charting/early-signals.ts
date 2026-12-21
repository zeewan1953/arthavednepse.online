/**
 * Smart Signals BUY/SELL - price action + volume system.
 *
 * Same file, same entry point (earlyBuySellSignals), same output shape,
 * same chart integration. Only the signal logic changes.
 *
 * The old DMA/TMA crossover and Supertrend exit no longer create
 * Smart Signals. Standalone TMA / DMA / Supertrend chart indicators
 * are unchanged; they are simply not used inside this engine.
 *
 * Rules (closed bars only, no look-ahead, 9/20 moving averages):
 *   - Zones first: an order block (the last opposite candle before a
 *     strong displacement candle) acts as a demand zone (support) or
 *     a supply zone (resistance). A zone is known only from the
 *     displacement bar onward, and dies when price closes through it.
 *   - EMA(20) is a gate, not just a reference: a BUY may fire only
 *     when price is above EMA(20) and has not closed below it inside
 *     the touch window (the zone must sit in an EMA(20)-confirmed
 *     up area); a SELL may fire only when price is below EMA(20)
 *     and has not closed above it inside the touch window. Zones
 *     on the wrong side of EMA(20) never produce a signal, which
 *     removes the middle false signals between the fast turns.
 *   - BUY (flat only): demand-zone touch in the last 5 bars,
 *     EMA(20) gate above, EMA(9) turns up on the signal bar, bar
 *     closes up, and volume confirms when volume is known
 *     (touch or signal bar at least 1.2x the prior 20-bar average).
 *     Unknown volume (v <= 0, or fewer than 10 known bars in the
 *     last 20) is neutral: it never blocks and is never faked.
 *   - SELL (exit after BUY only): supply-zone touch in the last
 *     5 bars, EMA(20) gate below, EMA(9) turns down, bar closes
 *     down, volume confirms under the same rule. No short entry.
 *   - One signal per zone, sides always alternate (BUY, SELL, BUY),
 *     minimum 3 bars between signals. No repaint: every value on a
 *     signal bar uses only bars up to that bar.
 *
 * Nothing is plotted except BUY/SELL markers.
 */

import { atr, type Bar } from "./indicators";

export type EarlySignalSide = "BUY" | "SELL";
export type EarlySignal = {
  time: number;
  side: EarlySignalSide;
  tier: "early" | "confirmed";
  /** index into the bars array this signal belongs to */
  index: number;
};

// Price-action confirmation averages: short EMA(9) direction change,
// slow EMA(20) reference. Short averages react early; the zone touch
// and the up/down close are the price-action confirmation.
const FAST_MA_PERIOD = 9;
const SLOW_MA_PERIOD = 20;
const ATR_PERIOD = 14;
const ADX_MIN = 25;
const MIN_GAP_BARS = 5;
// Displacement candle: body at least this many ATR(previous bar).
const DISPLACEMENT_ATR = 1.2;
// Zone search: opposite candle within this many bars before displacement.
const ZONE_SEARCH_BARS = 6;
// Price must have touched the zone within this many bars of the signal.
const TOUCH_WINDOW_BARS = 4;
// Zone tolerance as a fraction of ATR (touch / invalidation).
const ZONE_TOL_ATR = 0.25;
// High-volume confirmation: at least this x the prior 20-bar average.
const VOLUME_MULT = 1.2;
const VOLUME_LOOKBACK = 20;
const VOLUME_MIN_KNOWN = 10;
const MIN_BARS = 35;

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

/** EMA series seeded with SMA(period) at index period-1 (prefix-stable). */
function emaValues(values: number[], period: number): Array<number | null> {
  const out: Array<number | null> = values.map(() => null);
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

/** Demand/supply zone from an order block: the last opposite candle
 *  before a strong displacement candle. knownIndex is the displacement
 *  bar; the zone can never be known before it (no repaint). */
type SignalZone = {
  kind: "demand" | "supply";
  lo: number;
  hi: number;
  knownIndex: number;
  used: boolean;
  invalid: boolean;
};

function buildSignalZones(bars: Bar[], atrV: Array<number | null>): SignalZone[] {
  const zones: SignalZone[] = [];
  const seen = new Set<string>();
  for (let d = 1; d < bars.length; d++) {
    const av = atrV[d - 1];
    if (av == null || !(av > 0)) continue;
    const body = bars[d].c - bars[d].o;
    if (Math.abs(body) < DISPLACEMENT_ATR * av) continue;
    const bull = body > 0;
    let j = -1;
    for (let k = d - 1; k >= Math.max(0, d - ZONE_SEARCH_BARS); k--) {
      const opposite = bull ? bars[k].c < bars[k].o : bars[k].c > bars[k].o;
      if (opposite) { j = k; break; }
    }
    if (j < 0) continue;
    const kind = bull ? "demand" : "supply";
    const key = kind + ":" + j;
    if (seen.has(key)) continue;
    seen.add(key);
    zones.push({
      kind,
      lo: bars[j].l,
      hi: bars[j].h,
      knownIndex: d,
      used: false,
      invalid: false,
    });
  }
  zones.sort((a, b) => a.knownIndex - b.knownIndex);
  return zones;
}

export function earlyBuySellSignals(bars: Bar[]): EarlySignal[] {
  const n = bars.length;
  if (n < MIN_BARS) return [];

  const closes = bars.map((b) => b.c);
  const emaFast = emaValues(closes, FAST_MA_PERIOD);
  const emaSlow = emaValues(closes, SLOW_MA_PERIOD);
  const atrV = byTime(bars, atr(bars, ATR_PERIOD));
  const zones = buildSignalZones(bars, atrV);

  // Known-volume prefix sums (v > 0 only; v <= 0 means unknown volume).
  const volKnownPrefix = new Array<number>(n + 1).fill(0);
  const volSumPrefix = new Array<number>(n + 1).fill(0);
  for (let i = 0; i < n; i++) {
    volKnownPrefix[i + 1] = volKnownPrefix[i] + (bars[i].v > 0 ? 1 : 0);
    volSumPrefix[i + 1] = volSumPrefix[i] + (bars[i].v > 0 ? bars[i].v : 0);
  }
  // "high" = known and >= VOLUME_MULT x prior-20 average;
  // "known" = known but not high; "unknown" = no usable volume read.
  const volumeState = (k: number): "high" | "known" | "unknown" => {
    if (!(bars[k].v > 0)) return "unknown";
    const from = Math.max(0, k - VOLUME_LOOKBACK);
    const cnt = volKnownPrefix[k] - volKnownPrefix[from];
    if (cnt < VOLUME_MIN_KNOWN) return "unknown";
    const avg = (volSumPrefix[k] - volSumPrefix[from]) / cnt;
    if (!(avg > 0)) return "unknown";
    return bars[k].v >= VOLUME_MULT * avg ? "high" : "known";
  };
  // Volume confirms if any bar in [from, to] is high. Known-but-low
  // volume blocks. Fully unknown volume is neutral (never faked).
  const volumeConfirmed = (from: number, to: number): boolean => {
    let anyKnown = false;
    for (let k = from; k <= to; k++) {
      const st = volumeState(k);
      if (st === "high") return true;
      if (st === "known") anyKnown = true;
    }
    return !anyKnown;
  };

  const tolAt = (k: number) => ZONE_TOL_ATR * (atrV[k] ?? atrV[k - 1] ?? 0);
  const touches = (zone: SignalZone, k: number): boolean => {
    const tol = tolAt(k);
    if (zone.kind === "demand") {
      return bars[k].l <= zone.hi + tol && bars[k].c >= zone.lo - tol;
    }
    return bars[k].h >= zone.lo - tol && bars[k].c <= zone.hi + tol;
  };
  // Latest bar in the touch window where price touched this zone.
  const latestTouch = (zone: SignalZone, i: number): number => {
    const from = Math.max(zone.knownIndex, i - (TOUCH_WINDOW_BARS - 1));
    for (let k = i; k >= from; k--) {
      if (touches(zone, k)) return k;
    }
    return -1;
  };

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

  for (let i = 2; i < n; i++) {
    const b = bars[i];
    // Invalidate zones closed through on the previous bar.
    for (const z of zones) {
      if (z.invalid || z.knownIndex >= i) continue;
      const tol = tolAt(i - 1);
      if (z.kind === "demand" && bars[i - 1].c < z.lo - tol) z.invalid = true;
      else if (z.kind === "supply" && bars[i - 1].c > z.hi + tol) z.invalid = true;
    }

    const f0 = emaFast[i - 2], f1 = emaFast[i - 1], f2 = emaFast[i];
    const slowOk = emaSlow[i] != null;
    if (!slowOk || f0 == null || f1 == null || f2 == null) continue;
    const fastTurnUp = f1 <= f0 && f2 > f1;
    const fastTurnDn = f1 >= f0 && f2 < f1;

    // EMA(20) gate (the main level check): BUY needs price above
    // EMA(20) with no close below it from the touch bar to now;
    // SELL needs price below EMA(20) with no close above it from
    // the touch bar to now. A missing EMA(20) value blocks.
    const sNow = emaSlow[i];
    const ema20Above = (from: number): boolean => {
      for (let k = from; k <= i; k++) {
        const sv = emaSlow[k];
        if (sv == null || bars[k].c <= sv) return false;
      }
      return true;
    };
    const ema20Below = (from: number): boolean => {
      for (let k = from; k <= i; k++) {
        const sv = emaSlow[k];
        if (sv == null || bars[k].c >= sv) return false;
      }
      return true;
    };

    if (inLong) {
      // Exit only: supply-zone touch + EMA(20) below-gate +
      // EMA(9) turn down + down close + volume confirmation.
      if (fastTurnDn && b.c <= b.o) {
        for (const z of zones) {
          if (z.kind !== "supply" || z.used || z.invalid || z.knownIndex > i) continue;
          const touch = latestTouch(z, i);
          if (touch < 0) continue;
          if (sNow == null || !ema20Below(touch)) continue;
          if (!volumeConfirmed(touch, i)) continue;
          if (push("SELL", i)) { z.used = true; inLong = false; }
          break;
        }
      }
      continue;
    }

    // Flat: only a demand-zone touch + EMA(20) above-gate +
    // EMA(9) turn up + up close + volume confirmation creates BUY.
    if (fastTurnUp && b.c >= b.o) {
      // Trend filter: only buy when price is above its 50-bar average,
      // to avoid firing in bearish/sideways chop.
      const w = Math.min(50, i + 1);
      const sma50 = w >= 20 ? bars.slice(i - w + 1, i + 1).reduce((a, x) => a + x.c, 0) / w : null;
      if (sma50 == null || b.c <= sma50) continue;
      for (const z of zones) {
        if (z.kind !== "demand" || z.used || z.invalid || z.knownIndex > i) continue;
        const touch = latestTouch(z, i);
        if (touch < 0) continue;
        if (sNow == null || !ema20Above(touch)) continue;
        if (!volumeConfirmed(touch, i)) continue;
        if (push("BUY", i)) { z.used = true; inLong = true; }
        break;
      }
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
