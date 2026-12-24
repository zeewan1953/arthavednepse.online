/**
 * Pure math used by the custom chart studies.
 *
 * Keeping the formulas here gives one source of truth: the studies below use
 * the step functions for live bars, and the unit tests use the series helpers.
 */

export type MacdPoint = { macd: number; signal: number; hist: number };
export type VwmoPoint = { osc: number | null; signal: number | null };

/** One EMA step. A non-finite previous value seeds the EMA with the input. */
export function emaStep(prev: number, value: number, period: number): number {
  if (!Number.isFinite(value)) return prev;
  if (!Number.isFinite(prev)) return value;
  const alpha = 2 / (Math.max(1, period) + 1);
  return alpha * value + (1 - alpha) * prev;
}

/** Same lag rule as the dashboard's Zero Lag EMA (src/lib/charting/indicators-extra2.ts). */
export function zlemaLag(period: number): number {
  return Math.max(1, Math.floor((Math.max(2, period) - 1) / 2));
}

/**
 * One Zero Lag EMA step: EMA of (2*price - EMA(price, lag)).
 * The dashboard uses the same de-lagging formula, so both charts agree.
 */
export function zlemaStep(prevZlema: number, lagEma: number, price: number, period: number): number {
  return emaStep(prevZlema, 2 * price - lagEma, period);
}

export function zlemaSeries(values: number[], period: number): number[] {
  const lagEma = emaSeries(values, zlemaLag(period));
  return emaSeries(values.map((v, i) => 2 * v - lagEma[i]), period);
}

function emaSeries(values: number[], period: number): number[] {
  let prev = NaN;
  return values.map((v) => {
    prev = emaStep(prev, v, period);
    return prev;
  });
}

/** Zero Lag MACD: ZLEMA(fast) - ZLEMA(slow), signal EMA, histogram. */
export function zeroLagMacd(values: number[], fast = 12, slow = 26, signal = 9): MacdPoint[] {
  const fastLine = zlemaSeries(values, fast);
  const slowLine = zlemaSeries(values, slow);
  const macd = fastLine.map((v, i) => v - slowLine[i]);
  const signalLine = emaSeries(macd, signal);
  return macd.map((v, i) => ({ macd: v, signal: signalLine[i], hist: v - signalLine[i] }));
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Volume Weighted Median: sort price levels, walk up while adding volume, and
 * return the price where cumulative volume reaches half of the total. When all
 * volumes are zero the plain median is used.
 */
export function volumeWeightedMedian(prices: number[], volumes: number[]): number | null {
  const rows = prices
    .map((price, i) => ({ price, volume: Math.max(0, Number(volumes[i]) || 0) }))
    .filter((r) => Number.isFinite(r.price));
  if (!rows.length) return null;
  const total = rows.reduce((a, r) => a + r.volume, 0);
  if (total <= 0) return median(rows.map((r) => r.price));
  rows.sort((a, b) => a.price - b.price);
  const half = total / 2;
  let cumulative = 0;
  for (const r of rows) {
    cumulative += r.volume;
    if (cumulative >= half) return r.price;
  }
  return rows[rows.length - 1]?.price ?? null;
}

/**
 * Volume Weighted Median Oscillator: percentage distance of price from the
 * volume weighted median of the last `length` bars, smoothed with an EMA and
 * with an optional signal EMA. The first `length - 1` bars are warm-up.
 */
export function vwmoSeries(
  bars: Array<{ price: number; volume: number }>,
  length = 20,
  smoothing = 3,
  signalLength = 9,
): VwmoPoint[] {
  const out: VwmoPoint[] = [];
  let smooth = NaN;
  let signal = NaN;
  for (let i = 0; i < bars.length; i++) {
    if (i < length - 1) {
      out.push({ osc: null, signal: null });
      continue;
    }
    const window = bars.slice(i - length + 1, i + 1);
    const vwm = volumeWeightedMedian(
      window.map((b) => b.price),
      window.map((b) => b.volume),
    );
    if (vwm == null || vwm === 0) {
      out.push({ osc: null, signal: null });
      continue;
    }
    const raw = ((bars[i].price - vwm) / vwm) * 100;
    smooth = emaStep(smooth, raw, smoothing);
    signal = emaStep(signal, smooth, signalLength);
    out.push({ osc: smooth, signal });
  }
  return out;
}
