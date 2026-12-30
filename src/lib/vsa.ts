// Volume Spread Analysis (VSA) engine.
//
// This module implements established VSA patterns based on Wyckoff's Volume,
// Spread and Closing Position analysis. It does NOT invent proprietary rules.
// Pattern definitions follow the classic literature (Tom Williams' VSA and
// Wyckoff's original work).
//
// The Bullish/Bearish Pressure Meter (0-100) is a NORMALISED PRESENTATION
// LAYER derived from the detected VSA evidence. It is NOT an official VSA
// probability and is NOT a guaranteed price movement prediction.
//
// See docs/VSA_PRESSURE_METER.md for the scoring documentation.

export type Bar = {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

export type VSAPattern =
  | "no_demand"
  | "no_supply"
  | "stopping_volume"
  | "upthrust"
  | "shakeout"
  | "absorption"
  | "effort_vs_result"
  | "climactic_volume"
  | "sign_of_strength"
  | "sign_of_weakness"
  | "none";

export type SupportResistance = {
  support: number | null;
  resistance: number | null;
};

/**
 * Compute nearest support/resistance using confirmed 5-bar pivots (left=2, right=2).
 * A pivot high at bar i requires high[i] to be the max of bars [i-2..i+2].
 * A pivot low at bar i requires low[i] to be the min of bars [i-2..i+2].
 * The last 2 bars cannot be confirmed pivots (need right-side context).
 * Support = highest pivot low below current price.
 * Resistance = lowest pivot high above current price.
 * Returns null when no qualifying pivot exists (no fabrication).
 */
export function computeSupportResistance(bars: Bar[]): SupportResistance {
  const n = bars.length;
  if (n < 7) return { support: null, resistance: null };
  const last = bars[n - 1];
  const cur = last.close;
  const pivotHighs: number[] = [];
  const pivotLows: number[] = [];
  for (let i = 2; i <= n - 3; i++) {
    const left = i - 2;
    const right = i + 2;
    let isHigh = true;
    let isLow = true;
    for (let j = left; j <= right; j++) {
      if (bars[j].high > bars[i].high) isHigh = false;
      if (bars[j].low < bars[i].low) isLow = false;
    }
    if (isHigh) pivotHighs.push(bars[i].high);
    if (isLow) pivotLows.push(bars[i].low);
  }
  // Resistance: lowest pivot high strictly above current price.
  const resCandidates = pivotHighs.filter((p) => p > cur);
  const resistance = resCandidates.length ? Math.min(...resCandidates) : null;
  // Support: highest pivot low strictly below current price.
  const supCandidates = pivotLows.filter((p) => p < cur);
  const support = supCandidates.length ? Math.max(...supCandidates) : null;
  return { support, resistance };
}

export type VSAResult = {
  pattern: VSAPattern;
  label: string; // human-readable
  bullish: boolean | null; // true=bullish, false=bearish, null=neutral
  pressure: number; // 0-100 bullish pressure
  note: string;
};

// Average volume over the last N bars (excluding the last bar itself).
function avgVolume(bars: Bar[], n: number): number {
  const slice = bars.slice(-(n + 1), -1);
  if (slice.length === 0) return 0;
  return slice.reduce((a, b) => a + (b.volume || 0), 0) / slice.length;
}

// Spread = high - low.
function spread(b: Bar): number {
  return Math.max(0, b.high - b.low);
}

// Close position within the bar's range: 0 = at low, 1 = at high.
function closePosition(b: Bar): number {
  const s = spread(b);
  if (s <= 0) return 0.5;
  return (b.close - b.low) / s;
}

// Relative volume vs N-day average.
function relVolume(b: Bar, bars: Bar[], n: number): number {
  const a = avgVolume(bars, n);
  if (a <= 0) return 1;
  return (b.volume || 0) / a;
}

/**
 * Detect the dominant VSA pattern on the LAST bar, using the preceding bars
 * for context (as VSA itself requires).
 */
export function detectVSA(bars: Bar[]): VSAResult {
  const n = bars.length;
  if (n < 5) {
    return { pattern: "none", label: "Insufficient data", bullish: null, pressure: 50, note: "Need at least 5 bars." };
  }
  const last = bars[n - 1];
  const prev = bars[n - 2];
  const s = spread(last);
  const cp = closePosition(last);
  const rv = relVolume(last, bars, 20);
  const avg20 = avgVolume(bars, 20);
  const avgSpread = bars.slice(-21, -1).reduce((a, b) => a + spread(b), 0) / Math.max(1, Math.min(20, n - 1));
  const narrowSpread = s < avgSpread * 0.7;
  const wideSpread = s > avgSpread * 1.3;
  const highVol = rv >= 1.5;
  const veryHighVol = rv >= 2.0;
  const lowVol = rv <= 0.8;
  const upBar = last.close > prev.close;
  const downBar = last.close < prev.close;

  // Trend context: last 10 bars direction.
  const recentCloses = bars.slice(-11, -1).map((b) => b.close);
  const trendUp = recentCloses.length >= 2 && recentCloses[recentCloses.length - 1] > recentCloses[0];

  let pattern: VSAPattern = "none";
  let bullish: boolean | null = null;
  let note = "";

  // 1. Climactic volume (very high volume, wide spread) - exhaustion.
  if (veryHighVol && wideSpread) {
    if (downBar) {
      pattern = "climactic_volume";
      bullish = true; // selling climax -> potential bottom
      note = "Selling climax: very high volume with wide down spread. Potential exhaustion of sellers.";
    } else {
      pattern = "climactic_volume";
      bullish = false; // buying climax -> potential top
      note = "Buying climax: very high volume with wide up spread. Potential exhaustion of buyers.";
    }
  }
  // 2. Stopping volume: down bar, high volume, close off lows (in lower half but not at low).
  else if (downBar && highVol && cp > 0.35 && cp < 0.7) {
    pattern = "stopping_volume";
    bullish = true;
    note = "Stopping volume: down bar with high volume, close off the lows. Absorption of selling.";
  }
  // 3. Upthrust: price pushed above recent high then closed in lower half, high volume.
  else if (highVol && last.high > (bars.slice(-21, -1).reduce((a, b) => Math.max(a, b.high), 0)) && cp < 0.4) {
    pattern = "upthrust";
    bullish = false;
    note = "Upthrust: price pushed above recent high then closed in lower half on high volume. Bearish.";
  }
  // 4. Shakeout: price dropped below recent low then closed in upper half, high volume.
  else if (highVol && last.low < (bars.slice(-21, -1).reduce((a, b) => Math.min(a, b.low), Infinity)) && cp > 0.6) {
    pattern = "shakeout";
    bullish = true;
    note = "Shakeout: price dropped below recent low then closed in upper half on high volume. Bullish.";
  }
  // 5. Absorption: high volume, narrow spread, close in middle.
  else if (highVol && narrowSpread && cp > 0.35 && cp < 0.65) {
    pattern = "absorption";
    bullish = true;
    note = "Absorption: high volume with narrow spread, close in middle. Effort without result.";
  }
  // 6. No Demand: narrow spread, close in lower half, low volume, up or flat.
  else if (narrowSpread && cp < 0.45 && lowVol) {
    pattern = "no_demand";
    bullish = false;
    note = "No demand: narrow spread, close in lower half, low volume. Lack of buying interest.";
  }
  // 7. No Supply: narrow spread, close in upper half, low volume.
  else if (narrowSpread && cp > 0.55 && lowVol) {
    pattern = "no_supply";
    bullish = true;
    note = "No supply: narrow spread, close in upper half, low volume. Lack of selling pressure.";
  }
  // 8. Sign of Strength: wide up spread, close near high, high volume, after decline.
  else if (wideSpread && upBar && cp > 0.7 && highVol && !trendUp) {
    pattern = "sign_of_strength";
    bullish = true;
    note = "Sign of strength: wide up spread, close near high, high volume after a decline.";
  }
  // 9. Sign of Weakness: wide down spread, close near low, high volume, after advance.
  else if (wideSpread && downBar && cp < 0.3 && highVol && trendUp) {
    pattern = "sign_of_weakness";
    bullish = false;
    note = "Sign of weakness: wide down spread, close near low, high volume after an advance.";
  }
  // 10. Effort vs Result: high volume but small price change.
  else if (highVol && narrowSpread) {
    pattern = "effort_vs_result";
    bullish = upBar ? true : downBar ? false : null;
    note = "Effort vs result: high volume with small price change. Watch for absorption.";
  } else {
    pattern = "none";
    bullish = null;
    note = "No clear VSA pattern on the latest bar.";
  }

  // Pressure score: start 50, adjust by pattern + volume + close position.
  let pressure = 50;
  if (bullish === true) pressure += 20;
  if (bullish === false) pressure -= 20;
  // Close position contribution: high close = more bullish (max +/-10).
  pressure += (cp - 0.5) * 20;
  // Volume trend: high volume on up bar adds, on down bar subtracts.
  if (upBar && highVol) pressure += 5;
  if (downBar && highVol) pressure -= 5;
  // Clamp.
  pressure = Math.max(0, Math.min(100, Math.round(pressure)));

  const labels: Record<VSAPattern, string> = {
    no_demand: "No Demand",
    no_supply: "No Supply",
    stopping_volume: "Stopping Volume",
    upthrust: "Upthrust",
    shakeout: "Shakeout",
    absorption: "Absorption",
    effort_vs_result: "Effort vs Result",
    climactic_volume: "Climactic Volume",
    sign_of_strength: "Sign of Strength",
    sign_of_weakness: "Sign of Weakness",
    none: "None",
  };

  return { pattern, label: labels[pattern], bullish, pressure, note };
}
