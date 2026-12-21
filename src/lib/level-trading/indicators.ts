// ─── Small, tested indicator helpers for Level Trading ──────────────────────
// Pure functions over real closes/bars. Null when history is too short.

export function sma(values: number[], period: number): number | null {
  if (period <= 0 || values.length < period) return null;
  const slice = values.slice(-period);
  const sum = slice.reduce((s, v) => s + v, 0);
  return sum / period;
}

export function ema(values: number[], period: number): number | null {
  if (period <= 0 || values.length < period) return null;
  const k = 2 / (period + 1);
  let out = values.slice(0, period).reduce((s, v) => s + v, 0) / period;
  for (let i = period; i < values.length; i++) out = values[i] * k + out * (1 - k);
  return out;
}

export type BarLike = { high: number; low: number; close: number };

/** True range average over the last `period` sessions (Wilder-free simple ATR). */
export function atr(bars: BarLike[], period = 14): number | null {
  if (bars.length <= period) return null;
  const trs: number[] = [];
  for (let i = 1; i < bars.length; i++) {
    const c = bars[i];
    const pc = bars[i - 1].close;
    trs.push(Math.max(c.high - c.low, Math.abs(c.high - pc), Math.abs(c.low - pc)));
  }
  return trs.slice(-period).reduce((s, v) => s + v, 0) / period;
}

export function rsi(values: number[], period = 14): number | null {
  if (values.length <= period) return null;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const d = values[i] - values[i - 1];
    if (d >= 0) gain += d;
    else loss -= d;
  }
  let avgGain = gain / period;
  let avgLoss = loss / period;
  for (let i = period + 1; i < values.length; i++) {
    const d = values[i] - values[i - 1];
    avgGain = (avgGain * (period - 1) + Math.max(d, 0)) / period;
    avgLoss = (avgLoss * (period - 1) + Math.max(-d, 0)) / period;
  }
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

/** On-balance volume trend: OBV(now) − OBV(k days ago). */
export function obvSlope(bars: BarLike[] & { volume: number }[], lookback = 20): number | null {
  if (bars.length < lookback + 1) return null;
  const obv = [0];
  for (let i = 1; i < bars.length; i++) {
    const dir = bars[i].close > bars[i - 1].close ? 1 : bars[i].close < bars[i - 1].close ? -1 : 0;
    obv.push(obv[i - 1] + dir * (bars[i].volume ?? 0));
  }
  return obv[obv.length - 1] - obv[obv.length - 1 - lookback];
}

/** % return over `days` sessions. Null when history is too short. */
export function returnPct(closes: number[], days: number): number | null {
  if (closes.length <= days) return null;
  const past = closes[closes.length - 1 - days];
  const now = closes[closes.length - 1];
  if (!(past > 0)) return null;
  return (now / past - 1) * 100;
}

/** Median of real values (null when empty). */
export function median(values: number[]): number | null {
  const v = values.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

/** A value that is still rising: current > value `lookback` sessions ago. */
export function isRising(values: number[], period: number, lookback = 20): boolean | null {
  if (values.length < period + lookback) return null;
  const now = sma(values, period);
  const then = sma(values.slice(0, values.length - lookback), period);
  if (now === null || then === null) return null;
  return now > then;
}

// ─── Prompt 1.10 §A: DMA/TMA cross event, Supertrend, OBV confirmation ──────
// DMA/TMA definitions are the existing ones from
// tactical-analysis/calculation/movingAverage.ts (tmaDmaCrossover):
// TMA(p) = SMA over SMA of period p; DMA = SMA(p) displaced back `displacement`
// sessions. Those helpers are reused here in series form so the exact CROSS
// DATE and the days since the cross can be reported.

/** Full SMA series aligned to `values` (null before the first full window). */
export function smaSeriesAligned(values: number[], period: number): Array<number | null> {
  const out: Array<number | null> = values.map(() => null);
  if (period <= 0) return out;
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

/** TMA series aligned to `values`: SMA(period) of the SMA(period) series. */
export function tmaSeriesAligned(values: number[], period: number): Array<number | null> {
  const sm = smaSeriesAligned(values, period);
  const out: Array<number | null> = values.map(() => null);
  let sum = 0;
  let count = 0;
  for (let i = 0; i < values.length; i++) {
    const v = sm[i];
    if (v === null) continue;
    sum += v;
    count++;
    if (count > period) {
      const drop = sm[i - period];
      if (drop !== null) sum -= drop;
      count--;
    }
    if (count >= period) out[i] = sum / period;
  }
  return out;
}

export type DmaTmaState = {
  /** Last session where DMA was at/below TMA and then above it (cross date). */
  crossIndex: number | null;
  crossDate: string | null;
  /** Trading sessions from that cross to the last bar (0 = cross on last bar). */
  daysSinceCross: number | null;
  dma: number | null;
  tma: number | null;
  /** True when DMA is currently above TMA (the zone, NOT the event). */
  above: boolean | null;
};

/**
 * The most recent bullish DMA-over-TMA CROSSOVER EVENT. "Already above"
 * without a recent cross is reported as daysSinceCross > window by the caller;
 * here we always return the actual last cross (date + age) so LATE is visible.
 */
export function dmaTmaState(closes: number[], dates: string[], period = 20, displacement = 5): DmaTmaState {
  const n = closes.length;
  const none: DmaTmaState = { crossIndex: null, crossDate: null, daysSinceCross: null, dma: null, tma: null, above: null };
  if (n < period * 2 + displacement + 1) return none;
  const sm = smaSeriesAligned(closes, period);
  const tm = tmaSeriesAligned(closes, period);
  const dmaAt = (i: number): number | null => {
    const j = i - displacement;
    return j >= 0 && j < n ? sm[j] : null;
  };
  const lastDma = dmaAt(n - 1);
  const lastTma = tm[n - 1];
  if (lastDma === null || lastTma === null) return none;
  let crossIndex: number | null = null;
  for (let i = n - 1; i >= 1; i--) {
    const pd = dmaAt(i - 1);
    const pt = tm[i - 1];
    const nd = dmaAt(i);
    const nt = tm[i];
    if (pd === null || pt === null || nd === null || nt === null) continue;
    if (pd <= pt && nd > nt) {
      crossIndex = i;
      break;
    }
  }
  return {
    crossIndex,
    crossDate: crossIndex !== null ? (dates[crossIndex] ?? null) : null,
    daysSinceCross: crossIndex !== null ? n - 1 - crossIndex : null,
    dma: lastDma,
    tma: lastTma,
    above: lastDma > lastTma,
  };
}

/** Wilder-style ATR series aligned to bars (same smoothing as charting). */
export function atrSeriesAligned(bars: BarLike[], period: number): Array<number | null> {
  const out: Array<number | null> = bars.map(() => null);
  if (period <= 0 || bars.length < 2) return out;
  let prev = 0;
  for (let i = 1; i < bars.length; i++) {
    const c = bars[i];
    const pc = bars[i - 1].close;
    const tr = Math.max(c.high - c.low, Math.abs(c.high - pc), Math.abs(c.low - pc));
    prev = i <= period ? (prev * (i - 1) + tr) / i : (prev * (period - 1) + tr) / period;
    if (i >= 1) out[i] = prev;
  }
  return out;
}

export type SupertrendState = {
  /** The active Supertrend line value on the last bar (null = not enough data). */
  line: number | null;
  /** True when the line is acting as support, i.e. close above the line. */
  above: boolean | null;
  trendUp: boolean | null;
};

/** Supertrend line with the exact charting algorithm (atrRaw Wilder EMA-style). */
export function supertrendState(bars: BarLike[], period = 10, multiplier = 1.4): SupertrendState {
  const none: SupertrendState = { line: null, above: null, trendUp: null };
  if (bars.length < period + 2) return none;
  const a = atrSeriesAligned(bars, period);
  let trendUp = true;
  let band = 0;
  for (let i = period; i < bars.length; i++) {
    const aValue = a[i - 1] ?? a[bars.length - 1] ?? 0;
    const mid = (bars[i].high + bars[i].low) / 2;
    const upper = mid + multiplier * aValue;
    const lower = mid - multiplier * aValue;
    if (i === period) band = lower;
    else if (trendUp) band = Math.max(lower, band);
    else band = Math.min(upper, band);
    if (bars[i].close < band) {
      trendUp = false;
      band = upper;
    } else if (bars[i].close > band) {
      trendUp = true;
      band = lower;
    }
  }
  if (!Number.isFinite(band) || band <= 0) return none;
  const close = bars[bars.length - 1].close;
  return { line: band, above: close > band, trendUp };
}

/** OBV cumulative series (oldest first), 0 at the first bar. */
export function obvSeries(bars: Array<BarLike & { volume: number }>): number[] {
  const out: number[] = [];
  let total = 0;
  for (let i = 0; i < bars.length; i++) {
    if (i > 0) {
      if (bars[i].close > bars[i - 1].close) total += bars[i].volume ?? 0;
      else if (bars[i].close < bars[i - 1].close) total -= bars[i].volume ?? 0;
    }
    out.push(total);
  }
  return out;
}

export type ObvConfirm = {
  /** Rising over the lookback, above its average, or breaking its 10-day high. */
  confirmed: boolean | null;
  rising: boolean | null;
  /** OBV above its own `obvAvgPeriod`-session average (or 10-day high break). */
  aboveAvg: boolean | null;
  /** OBV at/above the highest OBV of the previous `obvHighLookback` sessions. */
  tenDayHighBreak: boolean | null;
  /** Price made a higher high while OBV made a lower high → veto. */
  bearishDivergence: boolean | null;
  obv: number | null;
  obvAvg: number | null;
};

/**
 * OBV confirmation (Prompt 1.10 §A(3)): OBV rising AND (above its average OR
 * breaking its 10-day high), with no bearish divergence veto. "Rising" is
 * OBV now above OBV `lookback` sessions ago.
 */
export function obvConfirmation(
  bars: Array<BarLike & { volume: number }>,
  opts: { avgPeriod?: number; highLookback?: number; lookback?: number; divergenceLookback?: number } = {},
): ObvConfirm {
  const avgPeriod = opts.avgPeriod ?? 20;
  const highLookback = opts.highLookback ?? 10;
  const lookback = opts.lookback ?? 20;
  const divLookback = opts.divergenceLookback ?? 20;
  const none: ObvConfirm = { confirmed: null, rising: null, aboveAvg: null, tenDayHighBreak: null, bearishDivergence: null, obv: null, obvAvg: null };
  if (bars.length < Math.max(avgPeriod, highLookback, lookback) + 1) return none;
  const obv = obvSeries(bars);
  const n = obv.length;
  const now = obv[n - 1];
  const rising = now > obv[n - 1 - lookback];
  const avgSlice = obv.slice(-avgPeriod);
  const avg = avgSlice.reduce((s, v) => s + v, 0) / avgSlice.length;
  const priorHighs = obv.slice(n - 1 - highLookback, n - 1);
  const tenDayHighBreak = priorHighs.length > 0 && now >= Math.max(...priorHighs);
  const aboveAvg = now > avg || tenDayHighBreak;
  // Bearish divergence: price high in the window is higher but OBV high is lower.
  const win = bars.slice(-divLookback - 1);
  const winObv = obv.slice(-divLookback - 1);
  let bearishDivergence = false;
  if (win.length >= 5) {
    const pNow = Math.max(...win.map((b) => b.high));
    const pPrevIdx = win.findIndex((b) => b.high === pNow);
    const pPrev = win.slice(0, Math.max(0, pPrevIdx)).map((b) => b.high);
    const oNow = Math.max(...winObv);
    const oPrevIdx = winObv.findIndex((v) => v === oNow);
    const oPrev = winObv.slice(0, Math.max(0, oPrevIdx));
    if (pPrev.length && oPrev.length) {
      bearishDivergence = pNow > Math.max(...pPrev) && oNow < Math.max(...oPrev);
    }
  }
  return {
    confirmed: rising && aboveAvg && !bearishDivergence,
    rising,
    aboveAvg,
    tenDayHighBreak,
    bearishDivergence,
    obv: now,
    obvAvg: avg,
  };
}
