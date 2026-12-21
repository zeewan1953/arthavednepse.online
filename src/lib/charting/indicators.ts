/**
 * Indicator maths for the chart.
 *
 * Pure functions only: no DOM, no network. Every value is computed from the
 * bars the chart already loaded from the NEPSE data store.
 */

export type Bar = { t: number; o: number; h: number; l: number; c: number; v: number };
export type Pt = { time: number; value: number };

const r2 = (n: number) => Math.round(n * 100) / 100;

export function sma(bars: Bar[], period: number): Pt[] {
  const out: Pt[] = [];
  let sum = 0;
  for (let i = 0; i < bars.length; i++) {
    sum += bars[i].c;
    if (i >= period) sum -= bars[i - period].c;
    if (i >= period - 1) out.push({ time: bars[i].t, value: r2(sum / period) });
  }
  return out;
}

function emaRaw(values: number[], period: number): number[] {
  const k = 2 / (period + 1);
  const out: number[] = [];
  let prev = values[0];
  for (let i = 0; i < values.length; i++) {
    prev = i === 0 ? values[0] : values[i] * k + prev * (1 - k);
    out.push(prev);
  }
  return out;
}

export function ema(bars: Bar[], period: number): Pt[] {
  const e = emaRaw(bars.map((b) => b.c), period);
  return bars.map((b, i) => ({ time: b.t, value: r2(e[i]) }));
}

export function wma(bars: Bar[], period: number): Pt[] {
  const out: Pt[] = [];
  for (let i = period - 1; i < bars.length; i++) {
    let sum = 0;
    let wsum = 0;
    for (let j = 0; j < period; j++) {
      const w = period - j;
      sum += bars[i - j].c * w;
      wsum += w;
    }
    out.push({ time: bars[i].t, value: r2(sum / wsum) });
  }
  return out;
}

export function hma(bars: Bar[], period: number): Pt[] {
  const wmaHalf = wma(bars, Math.max(1, Math.floor(period / 2)));
  const wmaFull = wma(bars, period);
  const raw: Pt[] = [];
  const halfByTime = new Map(wmaHalf.map((p) => [p.time, p.value]));
  for (const p of wmaFull) {
    const h = halfByTime.get(p.time);
    if (h != null) raw.push({ time: p.time, value: 2 * h - p.value });
  }
  if (raw.length === 0) return [];
  const sqrt = Math.max(1, Math.round(Math.sqrt(period)));
  const out: Pt[] = [];
  for (let i = sqrt - 1; i < raw.length; i++) {
    let sum = 0;
    let wsum = 0;
    for (let j = 0; j < sqrt; j++) {
      const w = sqrt - j;
      sum += raw[i - j].value * w;
      wsum += w;
    }
    out.push({ time: raw[i].time, value: r2(sum / wsum) });
  }
  return out;
}

export function vwap(bars: Bar[]): Pt[] {
  if (!bars.some((b) => b.v > 0)) return [];
  let pv = 0;
  let vol = 0;
  let prevDay = "";
  return bars.map((b) => {
    // Session reset on NPT day change, so intraday VWAP is per-session.
    const day = new Date((b.t + 5.75 * 3600) * 1000).toISOString().slice(0, 10);
    if (day !== prevDay) { pv = 0; vol = 0; prevDay = day; }
    pv += ((b.h + b.l + b.c) / 3) * b.v;
    vol += b.v;
    return { time: b.t, value: r2(vol > 0 ? pv / vol : b.c) };
  });
}

export function bollinger(bars: Bar[], period: number, mult: number) {
  const upper: Pt[] = [];
  const basis: Pt[] = [];
  const lower: Pt[] = [];
  for (let i = period - 1; i < bars.length; i++) {
    const win = bars.slice(i - period + 1, i + 1).map((b) => b.c);
    const mean = win.reduce((a, v) => a + v, 0) / period;
    const sd = Math.sqrt(win.reduce((a, v) => a + (v - mean) ** 2, 0) / period);
    basis.push({ time: bars[i].t, value: r2(mean) });
    upper.push({ time: bars[i].t, value: r2(mean + mult * sd) });
    lower.push({ time: bars[i].t, value: r2(mean - mult * sd) });
  }
  return { upper, basis, lower };
}

/** Bollinger bandwidth and percent B, calculated before display rounding. */
export function bollingerStudies(bars: Bar[], period = 20, mult = 2) {
  const width: Pt[] = [], percentB: Pt[] = [];
  if (period < 2 || mult <= 0) return { width, percentB };
  for (let i = period - 1; i < bars.length; i++) {
    const values = bars.slice(i-period+1, i+1).map(b => b.c);
    const mean = values.reduce((a,b) => a+b, 0)/period;
    const sd = Math.sqrt(values.reduce((a,b) => a+(b-mean)**2, 0)/period);
    const span = 2*mult*sd;
    if (mean !== 0) width.push({ time: bars[i].t, value: 100*span/mean });
    if (span > 0) percentB.push({ time: bars[i].t, value: (bars[i].c-(mean-mult*sd))/span });
  }
  return { width, percentB };
}

function atrRaw(bars: Bar[], period: number): number[] {
  const out: number[] = [];
  let prev = 0;
  for (let i = 1; i < bars.length; i++) {
    const tr = Math.max(
      bars[i].h - bars[i].l,
      Math.abs(bars[i].h - bars[i - 1].c),
      Math.abs(bars[i].l - bars[i - 1].c),
    );
    prev = i <= period ? (prev * (i - 1) + tr) / i : (prev * (period - 1) + tr) / period;
    out.push(prev);
  }
  return out;
}

export function atr(bars: Bar[], period = 14): Pt[] {
  const a = atrRaw(bars, period);
  return bars.slice(1).map((b, i) => ({ time: b.t, value: r2(a[i]) }));
}

export function supertrend(bars: Bar[], period: number, mult: number) {
  const up: Pt[] = [];
  const down: Pt[] = [];
  if (bars.length < period + 2) return { up, down };
  const a = atrRaw(bars, period);
  // Original Supertrend (Olivier Seban; TradingView / TA-Lib documented
  // algorithm): two bands are carried forward on every bar.
  //   hl2 = (high + low) / 2
  //   basicUpper = hl2 + mult * ATR;  basicLower = hl2 - mult * ATR
  //   finalUpper = basicUpper if basicUpper < prevFinalUpper
  //                or prevClose > prevFinalUpper, else prevFinalUpper
  //   finalLower = basicLower if basicLower > prevFinalLower
  //                or prevClose < prevFinalLower, else prevFinalLower
  // Downtrend until ATR exists. When the previous line was the upper
  // band: uptrend if close > finalUpper, else downtrend. When it was
  // the lower band: downtrend if close < finalLower, else uptrend.
  // The line is finalLower in an uptrend, finalUpper in a downtrend.
  let finalUpper = Infinity;
  let finalLower = -Infinity;
  let prevClose = bars[period - 1]?.c ?? bars[0].c;
  let wasUpper = true; // previous line was the upper band (start downtrend)
  for (let i = period; i < bars.length; i++) {
    const aValue = a[i - 1] ?? a[a.length - 1];
    const mid = (bars[i].h + bars[i].l) / 2;
    const basicUpper = mid + mult * aValue;
    const basicLower = mid - mult * aValue;
    if (basicUpper < finalUpper || prevClose > finalUpper) finalUpper = basicUpper;
    if (basicLower > finalLower || prevClose < finalLower) finalLower = basicLower;
    let trendUp: boolean;
    if (wasUpper) trendUp = bars[i].c > finalUpper;
    else trendUp = !(bars[i].c < finalLower);
    if (trendUp) {
      up.push({ time: bars[i].t, value: r2(finalLower) });
      wasUpper = false;
    } else {
      down.push({ time: bars[i].t, value: r2(finalUpper) });
      wasUpper = true;
    }
    prevClose = bars[i].c;
  }
  return { up, down };
}

export function donchian(bars: Bar[], period: number) {
  const upper: Pt[] = [];
  const lower: Pt[] = [];
  for (let i = period - 1; i < bars.length; i++) {
    const win = bars.slice(i - period + 1, i + 1);
    upper.push({ time: bars[i].t, value: r2(Math.max(...win.map((b) => b.h))) });
    lower.push({ time: bars[i].t, value: r2(Math.min(...win.map((b) => b.l))) });
  }
  return { upper, lower };
}

export function keltner(bars: Bar[], period: number, mult: number) {
  const mid = ema(bars, period);
  const a = atrRaw(bars, period);
  const atrByTime = new Map(bars.slice(1).map((b, i) => [b.t, a[i]]));
  const upper: Pt[] = [];
  const lower: Pt[] = [];
  for (const p of mid) {
    const av = atrByTime.get(p.time);
    if (av == null) continue;
    upper.push({ time: p.time, value: r2(p.value + mult * av) });
    lower.push({ time: p.time, value: r2(p.value - mult * av) });
  }
  return { mid, upper, lower };
}

export function rsi(bars: Bar[], period = 14): Pt[] {
  if (bars.length < period + 1) return [];
  const out: Pt[] = [];
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const d = bars[i].c - bars[i - 1].c;
    if (d >= 0) gain += d;
    else loss -= d;
  }
  gain /= period;
  loss /= period;
  const push = (i: number) => {
    const rs = loss === 0 ? 100 : gain / loss;
    out.push({ time: bars[i].t, value: r2(loss === 0 ? 100 : 100 - 100 / (1 + rs)) });
  };
  push(period);
  for (let i = period + 1; i < bars.length; i++) {
    const d = bars[i].c - bars[i - 1].c;
    gain = (gain * (period - 1) + Math.max(d, 0)) / period;
    loss = (loss * (period - 1) + Math.max(-d, 0)) / period;
    push(i);
  }
  return out;
}

export function macd(bars: Bar[], fast = 12, slow = 26, signalPeriod = 9) {
  if (bars.length < slow + signalPeriod) return { macd: [] as Pt[], signal: [] as Pt[], hist: [] as Pt[] };
  const f = emaRaw(bars.map((b) => b.c), fast);
  const s = emaRaw(bars.map((b) => b.c), slow);
  const line = bars.map((_, i) => f[i] - s[i]);
  const sig = emaRaw(line, signalPeriod);
  const outM: Pt[] = [];
  const outS: Pt[] = [];
  const outH: Pt[] = [];
  for (let i = slow - 1; i < bars.length; i++) {
    outM.push({ time: bars[i].t, value: r2(line[i]) });
    outS.push({ time: bars[i].t, value: r2(sig[i]) });
    outH.push({ time: bars[i].t, value: r2(line[i] - sig[i]) });
  }
  return { macd: outM, signal: outS, hist: outH };
}

/** RSI (14) values for the same bars the chart draws, with the Wilder
 *  smoothing and the 2-decimal values the chart panel shows. */
export function rsiSeries(bars: Bar[], period = 14): Pt[] {
  return rsi(bars, period);
}

export function macdSeries(bars: Bar[], fast = 12, slow = 26, signalPeriod = 9) {
  return macd(bars, fast, slow, signalPeriod);
}

/** Balance of Power: (close - open) / (high - low), smoothed by nothing. */
export function balanceOfPower(bars: Bar[], _length?: number): Pt[] {
  return bars
    .filter((b) => b.h > b.l)
    .map((b) => ({ time: b.t, value: r2((b.c - b.o) / (b.h - b.l)) }));
}

/** Price Volume Trend: cumulative percent change weighted by volume. */
export function priceVolumeTrend(bars: Bar[]): Pt[] {
  const out: Pt[] = [];
  let cum = 0;
  for (let i = 1; i < bars.length; i++) {
    const prev = bars[i - 1].c;
    if (prev !== 0) cum += ((bars[i].c - prev) / prev) * (bars[i].v ?? 0);
    out.push({ time: bars[i].t, value: r2(cum) });
  }
  return out;
}

export function stochastic(bars: Bar[], period = 14, smooth = 3) {
  const k: Pt[] = [];
  for (let i = period - 1; i < bars.length; i++) {
    const win = bars.slice(i - period + 1, i + 1);
    const hh = Math.max(...win.map((b) => b.h));
    const ll = Math.min(...win.map((b) => b.l));
    const val = hh === ll ? 50 : ((bars[i].c - ll) / (hh - ll)) * 100;
    k.push({ time: bars[i].t, value: r2(val) });
  }
  const d: Pt[] = [];
  for (let i = smooth - 1; i < k.length; i++) {
    const avg = k.slice(i - smooth + 1, i + 1).reduce((a, p) => a + p.value, 0) / smooth;
    d.push({ time: k[i].time, value: r2(avg) });
  }
  return { k, d };
}

export function cci(bars: Bar[], period = 20): Pt[] {
  const out: Pt[] = [];
  for (let i = period - 1; i < bars.length; i++) {
    const win = bars.slice(i - period + 1, i + 1).map((b) => (b.h + b.l + b.c) / 3);
    const mean = win.reduce((a, v) => a + v, 0) / period;
    const md = win.reduce((a, v) => a + Math.abs(v - mean), 0) / period;
    out.push({ time: bars[i].t, value: r2(md === 0 ? 0 : ((win[win.length - 1] - mean) / (0.015 * md))) });
  }
  return out;
}

export function roc(bars: Bar[], period = 12): Pt[] {
  const out: Pt[] = [];
  for (let i = period; i < bars.length; i++) {
    const prev = bars[i - period].c;
    out.push({ time: bars[i].t, value: r2(prev === 0 ? 0 : ((bars[i].c - prev) / prev) * 100) });
  }
  return out;
}

export function williamsR(bars: Bar[], period = 14): Pt[] {
  const out: Pt[] = [];
  for (let i = period - 1; i < bars.length; i++) {
    const win = bars.slice(i - period + 1, i + 1);
    const hh = Math.max(...win.map((b) => b.h));
    const ll = Math.min(...win.map((b) => b.l));
    out.push({ time: bars[i].t, value: r2(hh === ll ? -50 : ((hh - bars[i].c) / (hh - ll)) * -100) });
  }
  return out;
}

export function awesomeOscillator(bars: Bar[]): Pt[] {
  const median = bars.map((b) => (b.h + b.l) / 2);
  const fast = sma(bars.map((b) => ({ ...b, c: (b.h + b.l) / 2 })), 5);
  const slow = sma(bars.map((b) => ({ ...b, c: (b.h + b.l) / 2 })), 34);
  const slowMap = new Map(slow.map((p) => [p.time, p.value]));
  void median;
  const out: Pt[] = [];
  for (const p of fast) {
    const s = slowMap.get(p.time);
    if (s != null) out.push({ time: p.time, value: r2(p.value - s) });
  }
  return out;
}

export function trix(bars: Bar[], period = 15): Pt[] {
  const e1 = emaRaw(bars.map((b) => b.c), period);
  const e2 = emaRaw(e1, period);
  const e3 = emaRaw(e2, period);
  const out: Pt[] = [];
  for (let i = 1; i < bars.length; i++) {
    if (e3[i - 1] === 0) continue;
    out.push({ time: bars[i].t, value: r2(((e3[i] - e3[i - 1]) / e3[i - 1]) * 100) });
  }
  return out;
}

export function ppo(bars: Bar[], fast = 12, slow = 26): Pt[] {
  const f = emaRaw(bars.map((b) => b.c), fast);
  const s = emaRaw(bars.map((b) => b.c), slow);
  const out: Pt[] = [];
  for (let i = slow - 1; i < bars.length; i++) {
    out.push({ time: bars[i].t, value: r2(s[i] === 0 ? 0 : ((f[i] - s[i]) / s[i]) * 100) });
  }
  return out;
}

export function obv(bars: Bar[]): Pt[] {
  let total = 0;
  return bars.map((b, i) => {
    if (i > 0) {
      if (b.c > bars[i - 1].c) total += b.v;
      else if (b.c < bars[i - 1].c) total -= b.v;
    }
    return { time: b.t, value: total };
  });
}

export function mfi(bars: Bar[], period = 14): Pt[] {
  const out: Pt[] = [];
  for (let i = period; i < bars.length; i++) {
    let pos = 0;
    let neg = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const tp = (bars[j].h + bars[j].l + bars[j].c) / 3;
      const prevTp = (bars[j - 1].h + bars[j - 1].l + bars[j - 1].c) / 3;
      const flow = tp * bars[j].v;
      if (tp >= prevTp) pos += flow;
      else neg += flow;
    }
    const ratio = neg === 0 ? 100 : pos / neg;
    out.push({ time: bars[i].t, value: r2(neg === 0 ? 100 : 100 - 100 / (1 + ratio)) });
  }
  return out;
}

export function cmf(bars: Bar[], period = 20): Pt[] {
  const out: Pt[] = [];
  for (let i = period - 1; i < bars.length; i++) {
    let mfv = 0;
    let vol = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const range = bars[j].h - bars[j].l;
      const mult = range === 0 ? 0 : (bars[j].c - bars[j].l - (bars[j].h - bars[j].c)) / range;
      mfv += mult * bars[j].v;
      vol += bars[j].v;
    }
    out.push({ time: bars[i].t, value: r2(vol === 0 ? 0 : mfv / vol) });
  }
  return out;
}

export function accumulationDistribution(bars: Bar[]): Pt[] {
  let total = 0;
  return bars.map((b) => {
    const range = b.h - b.l;
    const mult = range === 0 ? 0 : (b.c - b.l - (b.h - b.c)) / range;
    total += mult * b.v;
    return { time: b.t, value: r2(total) };
  });
}

export function forceIndex(bars: Bar[], period = 13): Pt[] {
  const raw = bars.map((b, i) => ({ time: b.t, value: i === 0 ? 0 : (b.c - bars[i - 1].c) * b.v }));
  return sma(raw.map((p) => ({ t: p.time, o: 0, h: 0, l: 0, c: p.value, v: 0 })), period).map((p) => ({
    time: p.time,
    value: p.value,
  }));
}

export function volumeOscillator(bars: Bar[], fast = 5, slow = 10): Pt[] {
  const vBars = bars.map((b) => ({ ...b, c: b.v }));
  const f = sma(vBars, fast);
  const s = sma(vBars, slow);
  const sMap = new Map(s.map((p) => [p.time, p.value]));
  const out: Pt[] = [];
  for (const p of f) {
    const sv = sMap.get(p.time);
    if (sv != null) out.push({ time: p.time, value: r2(sv === 0 ? 0 : ((p.value - sv) / sv) * 100) });
  }
  return out;
}

export function stdev(bars: Bar[], period = 20): Pt[] {
  const out: Pt[] = [];
  for (let i = period - 1; i < bars.length; i++) {
    const win = bars.slice(i - period + 1, i + 1).map((b) => b.c);
    const mean = win.reduce((a, v) => a + v, 0) / period;
    out.push({ time: bars[i].t, value: r2(Math.sqrt(win.reduce((a, v) => a + (v - mean) ** 2, 0) / period)) });
  }
  return out;
}

export function historicalVolatility(bars: Bar[], period = 20): Pt[] {
  const out: Pt[] = [];
  for (let i = period; i < bars.length; i++) {
    const rets: number[] = [];
    for (let j = i - period + 1; j <= i; j++) {
      if (bars[j - 1].c > 0) rets.push(Math.log(bars[j].c / bars[j - 1].c));
    }
    const mean = rets.reduce((a, v) => a + v, 0) / (rets.length || 1);
    const sd = Math.sqrt(rets.reduce((a, v) => a + (v - mean) ** 2, 0) / (rets.length || 1));
    out.push({ time: bars[i].t, value: r2(sd * Math.sqrt(252) * 100) });
  }
  return out;
}

/** Classic floor pivot levels from the last bar. */
export function pivotLevels(bars: Bar[]) {
  const last = bars[bars.length - 1];
  if (!last) return null;
  const p = (last.h + last.l + last.c) / 3;
  return {
    p: r2(p),
    r1: r2(2 * p - last.l),
    s1: r2(2 * p - last.h),
    r2: r2(p + (last.h - last.l)),
    s2: r2(p - (last.h - last.l)),
    r3: r2(last.h + 2 * (p - last.l)),
    s3: r2(last.l - 2 * (last.h - p)),
  };
}

/** A price series turned into a percentage change from its first value. */
export function normalizePct(bars: Bar[]): Pt[] {
  if (bars.length === 0) return [];
  const base = bars[0].c;
  return bars.map((b) => ({ time: b.t, value: r2(base === 0 ? 0 : ((b.c - base) / base) * 100) }));
}

export function ichimoku(bars: Bar[], tenkan = 9, kijun = 26, senkou = 52) {
  const mid = (end: number, length: number) => {
    const win = bars.slice(end - length + 1, end + 1);
    return (Math.max(...win.map((b) => b.h)) + Math.min(...win.map((b) => b.l))) / 2;
  };
  const conversion: Pt[] = [], base: Pt[] = [], sa: Pt[] = [], sb: Pt[] = [], chikou: Pt[] = [];
  const offset = Math.max(0, kijun - 1);
  for (let i = 0; i < bars.length; i++) {
    const t = i >= tenkan - 1 ? mid(i, tenkan) : null;
    const k = i >= kijun - 1 ? mid(i, kijun) : null;
    if (t != null) conversion.push({ time: bars[i].t, value: r2(t) });
    if (k != null) base.push({ time: bars[i].t, value: r2(k) });
    if (i + offset < bars.length) {
      if (t != null && k != null) sa.push({ time: bars[i + offset].t, value: r2((t + k) / 2) });
      if (i >= senkou - 1) sb.push({ time: bars[i + offset].t, value: r2(mid(i, senkou)) });
    }
    if (i >= offset) chikou.push({ time: bars[i - offset].t, value: bars[i].c });
  }
  return { tenkan: conversion, kijun: base, senkouA: sa, senkouB: sb, chikou };
}

export function psar(bars: Bar[], step = 0.02, maxAf = 0.2): Pt[] {
  if (bars.length < 2) return [];
  const out: Pt[] = [];
  let sar = bars[0].l;
  let ep = bars[0].h;
  let af = step;
  let up = true;
  for (let i = 1; i < bars.length; i++) {
    const b = bars[i];
    let next = sar + af * (ep - sar);
    if (up) {
      next = Math.min(next, bars[i - 1].l, i > 1 ? bars[i - 2].l : bars[i - 1].l);
      if (b.l < next) { up = false; sar = ep; ep = b.l; af = step; next = sar + af * (ep - sar); }
      else if (b.h > ep) { ep = b.h; af = Math.min(maxAf, af + step); }
    } else {
      next = Math.max(next, bars[i - 1].h, i > 1 ? bars[i - 2].h : bars[i - 1].h);
      if (b.h > next) { up = true; sar = ep; ep = b.h; af = step; next = sar + af * (ep - sar); }
      else if (b.l < ep) { ep = b.l; af = Math.min(maxAf, af + step); }
    }
    out.push({ time: b.t, value: r2(next) });
    sar = next;
  }
  return out;
}

export function adx(bars: Bar[], period = 14) {
  const n = bars.length;
  const adxOut: Pt[] = [], plusDi: Pt[] = [], minusDi: Pt[] = [];
  if (n < period * 2 + 1) return { adx: adxOut, plusDi, minusDi };
  const trs: number[] = [], pdms: number[] = [], mdms: number[] = [];
  for (let i = 1; i < n; i++) {
    const tr = Math.max(bars[i].h - bars[i].l, Math.abs(bars[i].h - bars[i - 1].c), Math.abs(bars[i].l - bars[i - 1].c));
    const upM = bars[i].h - bars[i - 1].h;
    const dnM = bars[i - 1].l - bars[i].l;
    trs.push(tr);
    pdms.push(upM > dnM && upM > 0 ? upM : 0);
    mdms.push(dnM > upM && dnM > 0 ? dnM : 0);
  }
  const smooth = (arr: number[]) => {
    const out: number[] = [];
    let s = arr.slice(0, period).reduce((a, v) => a + v, 0);
    out.push(s);
    for (let i = period; i < arr.length; i++) { s = s - s / period + arr[i]; out.push(s); }
    return out;
  };
  const str = smooth(trs), sp = smooth(pdms), sm = smooth(mdms);
  const dx: number[] = [];
  for (let i = 0; i < sp.length; i++) {
    const pdi = str[i] === 0 ? 0 : (sp[i] / str[i]) * 100;
    const mdi = str[i] === 0 ? 0 : (sm[i] / str[i]) * 100;
    plusDi.push({ time: bars[i + period].t, value: r2(pdi) });
    minusDi.push({ time: bars[i + period].t, value: r2(mdi) });
    dx.push(pdi + mdi === 0 ? 0 : (Math.abs(pdi - mdi) / (pdi + mdi)) * 100);
  }
  if (dx.length >= period) {
    let s = dx.slice(0, period).reduce((a, v) => a + v, 0) / period;
    adxOut.push({ time: bars[period + period - 1].t, value: r2(s) });
    for (let i = period; i < dx.length; i++) {
      s = (s * (period - 1) + dx[i]) / period;
      adxOut.push({ time: bars[i + period].t, value: r2(s) });
    }
  }
  return { adx: adxOut, plusDi, minusDi };
}

export function aroon(bars: Bar[], period = 14) {
  const up: Pt[] = [], down: Pt[] = [];
  for (let i = period; i < bars.length; i++) {
    let hi = i - period, lo = i - period;
    for (let j = hi + 1; j <= i; j++) {
      if (bars[j].h >= bars[hi].h) hi = j;
      if (bars[j].l <= bars[lo].l) lo = j;
    }
    up.push({ time: bars[i].t, value: r2(100 * (period - (i - hi)) / period) });
    down.push({ time: bars[i].t, value: r2(100 * (period - (i - lo)) / period) });
  }
  return { up, down };
}

export function ultimateOscillator(bars: Bar[]) {
  const n = bars.length;
  const avg = (len: number, idx: number) => {
    let buy = 0, tr = 0;
    for (let j = Math.max(1, idx - len + 1); j <= idx; j++) {
      if (j >= n) break;
      const bp = bars[j].c - Math.min(bars[j].l, bars[j - 1].c);
      buy += bp;
      tr += Math.max(bars[j].h, bars[j - 1].c) - Math.min(bars[j].l, bars[j - 1].c);
    }
    return tr === 0 ? 50 : (buy / tr) * 100;
  };
  const out: Pt[] = [];
  for (let i = 28; i < n; i++) {
    const v = (4 * avg(7, i) + 2 * avg(14, i) + avg(28, i)) / 7;
    out.push({ time: bars[i].t, value: r2(v) });
  }
  return out;
}

export function zigzag(bars: Bar[], deviationPct = 5): Pt[] {
  if (bars.length < 2) return [];
  const out: Pt[] = [];
  let trend = 0;
  let lastIdx = 0;
  let extreme = bars[0].c;
  let base = bars[0].c;
  for (let i = 1; i < bars.length; i++) {
    const c = bars[i].c;
    if (trend >= 0) {
      if (c < base * (1 - deviationPct / 100)) {
        out.push({ time: bars[lastIdx].t, value: r2(base) });
        trend = -1; extreme = c; lastIdx = i; base = c;
      } else if (c > extreme) { extreme = c; lastIdx = i; }
    } else {
      if (c > base * (1 + deviationPct / 100)) {
        out.push({ time: bars[lastIdx].t, value: r2(base) });
        trend = 1; extreme = c; lastIdx = i; base = c;
      } else if (c < extreme) { extreme = c; lastIdx = i; }
    }
  }
  out.push({ time: bars[lastIdx].t, value: r2(base) });
  return out;
}

export function fractals(bars: Bar[]) {
  const up: Pt[] = [], dn: Pt[] = [];
  for (let i = 2; i < bars.length - 2; i++) {
    const h = bars[i].h, l = bars[i].l;
    if (h > bars[i - 1].h && h > bars[i - 2].h && h >= bars[i + 1].h && h >= bars[i + 2].h) up.push({ time: bars[i].t, value: r2(h) });
    if (l < bars[i - 1].l && l < bars[i - 2].l && l <= bars[i + 1].l && l <= bars[i + 2].l) dn.push({ time: bars[i].t, value: r2(l) });
  }
  return { up, down: dn };
}

/** Exponential moving average of an arbitrary value series (helper). */
function emaOf(vals: number[], period: number): number[] { return emaRaw(vals, period); }

/** True Range series (shared by several volatility indicators). */
function trueRanges(bars: Bar[]): number[] {
  return bars.map((b, i) => i === 0 ? b.h - b.l : Math.max(b.h - b.l, Math.abs(b.h - bars[i - 1].c), Math.abs(b.l - bars[i - 1].c)));
}

/** Double Exponential Moving Average (2·EMA − EMA of EMA). */
export function dema(bars: Bar[], period: number): Pt[] {
  const e1 = emaOf(bars.map((b) => b.c), period);
  const e2 = emaOf(e1, period);
  return bars.map((b, i) => ({ time: b.t, value: r2(2 * e1[i] - e2[i]) }));
}

/** Triple Exponential Moving Average (3·E1 − 3·E2 + E3). */
export function tema(bars: Bar[], period: number): Pt[] {
  const e1 = emaOf(bars.map((b) => b.c), period);
  const e2 = emaOf(e1, period);
  const e3 = emaOf(e2, period);
  return bars.map((b, i) => ({ time: b.t, value: r2(3 * e1[i] - 3 * e2[i] + e3[i]) }));
}

/** Kaufman Adaptive Moving Average — adapts to trend noise instead of a fixed lag. */
export function kama(bars: Bar[], period = 10, fast = 2, slow = 30) {
  const out: Pt[] = [];
  if (bars.length < period + 1) return out;
  const fastK = 2 / (fast + 1), slowK = 2 / (slow + 1);
  let prev = bars[0].c;
  for (let i = 0; i < bars.length; i++) {
    if (i < period) { out.push({ time: bars[i].t, value: r2(prev) }); continue; }
    const dir = Math.abs(bars[i].c - bars[i - period].c);
    let vol = 0;
    for (let j = i - period + 1; j <= i; j++) vol += Math.abs(bars[j].c - bars[j - 1].c);
    const er = vol === 0 ? 0 : dir / vol;
    const k = Math.pow(er * (fastK - slowK) + slowK, 2);
    prev = prev + k * (bars[i].c - prev);
    out.push({ time: bars[i].t, value: r2(prev) });
  }
  return out;
}

/** Vortex Indicator (+VM / −VM and their difference). */
export function vortex(bars: Bar[], period = 14) {
  const plus: Pt[] = [], minus: Pt[] = [], diff: Pt[] = [];
  const trs = trueRanges(bars);
  for (let i = period - 1; i < bars.length; i++) {
    const sum = trs.slice(i - period + 1, i + 1).reduce((a, v) => a + v, 0);
    if (sum === 0) continue;
    let pvm = 0, mvm = 0;
    for (let j = Math.max(1, i - period + 1); j <= i; j++) {
      pvm += Math.abs(bars[j].h - bars[j - 1].l);
      mvm += Math.abs(bars[j].l - bars[j - 1].h);
    }
    const p = pvm / sum, m = mvm / sum;
    plus.push({ time: bars[i].t, value: r2(p) }); minus.push({ time: bars[i].t, value: r2(m) });
    diff.push({ time: bars[i].t, value: r2(p - m) });
  }
  return { plus, minus, diff };
}

/** Detrended Price Oscillator — close minus a shifted moving average. */
export function dpo(bars: Bar[], period = 20): Pt[] {
  const shift = Math.floor(period / 2) + 1;
  const m = sma(bars, period);
  const byTime = new Map(m.map((p) => [p.time, p.value]));
  const out: Pt[] = [];
  for (let i = period - 1 + shift; i < bars.length; i++) {
    const ref = byTime.get(bars[i - shift].t);
    if (ref != null) out.push({ time: bars[i].t, value: r2(bars[i].c - ref) });
  }
  return out;
}

/** Percentage Price Oscillator histogram (PPO line minus its signal). */
export function ppoHist(bars: Bar[], fast = 12, slow = 26, sig = 9) {
  const p = ppo(bars, fast, slow);
  const s = emaOf(p.map((x) => x.value), sig).map((v, i) => ({ time: p[i].time, value: r2(v) }));
  const sMap = new Map(s.map((x) => [x.time, x.value]));
  return p.map((x, i) => ({ time: x.time, value: r2(x.value - (sMap.get(x.time) ?? s[i]?.value ?? x.value)) }));
}

/** Stochastic RSI — RSI of RSI, banded 0–100. */
export function stochRsi(bars: Bar[], rsiPeriod = 14, stochPeriod = 14): Pt[] {
  const r = rsi(bars, rsiPeriod).map((p) => p.value);
  const out: Pt[] = [];
  const times = bars.slice(rsiPeriod).map((b) => b.t);
  for (let i = stochPeriod - 1; i < r.length; i++) {
    const win = r.slice(i - stochPeriod + 1, i + 1);
    const hi = Math.max(...win), lo = Math.min(...win);
    const v = hi === lo ? 50 : ((r[i] - lo) / (hi - lo)) * 100;
    out.push({ time: times[i], value: r2(v) });
  }
  return out;
}

/** Relative Vigor Index — momentum from the close-open position of the range. */
export function rvi(bars: Bar[], period = 10): Pt[] {
  const num: number[] = [], den: number[] = [];
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    num.push(b.c - b.o);
    den.push(b.h - b.l);
  }
  const sm = (arr: number[]) => arr.map((_, i) => {
    const from = Math.max(0, i - (period - 1));
    const seg = arr.slice(from, i + 1);
    return seg.reduce((a, v) => a + v, 0) / (2 * seg.length - 1);
  });
  const n = sm(num), d = sm(den);
  const out: Pt[] = [];
  for (let i = period - 1; i < bars.length; i++) out.push({ time: bars[i].t, value: r2(d[i] === 0 ? 0 : n[i] / d[i]) });
  return out;
}

/** Klinger Volume Oscillator — volume-weighted force oscillator. */
export function kvo(bars: Bar[], fast = 34, slow = 55, sig = 13) {
  const force: number[] = bars.map((b, i) => {
    if (i === 0) return 0;
    const trend = b.c >= bars[i - 1].c ? 1 : -1;
    return trend * b.v;
  });
  const f = emaOf(force, fast), s = emaOf(force, slow);
  const line = bars.map((b, i) => ({ time: b.t, value: r2(f[i] - s[i]) }));
  const sigLine = emaOf(line.map((x) => x.value), sig).map((v, i) => ({ time: line[i].time, value: r2(v) }));
  const sMap = new Map(sigLine.map((p) => [p.time, p.value]));
  return { line, signal: sigLine, hist: bars.map((b, i) => ({ time: b.t, value: r2(line[i].value - (sMap.get(b.t) ?? 0)) })) };
}

/** Ease of Movement — price move per unit of volume, smoothed. */
export function eom(bars: Bar[], period = 14): Pt[] {
  const raw: number[] = bars.map((b, i) => {
    if (i === 0) return 0;
    const dist = (b.h + b.l) / 2 - (bars[i - 1].h + bars[i - 1].l) / 2;
    const box = b.v === 0 ? 0 : (b.h - b.l) / Math.max(1, b.v);
    return box === 0 ? 0 : dist / box;
  });
  const e = emaOf(raw, period);
  return bars.map((b, i) => ({ time: b.t, value: r2(e[i] * 100000) }));
}

/** Negative Volume Index — only moves on down-volume days. */
export function nvi(bars: Bar[]): Pt[] {
  let idx = 1000;
  return bars.map((b, i) => {
    if (i > 0 && b.v < bars[i - 1].v && bars[i - 1].c > 0) idx *= 1 + (b.c - bars[i - 1].c) / bars[i - 1].c;
    return { time: b.t, value: r2(idx) };
  });
}

/** Elder-Ray — bull/bear power from the extremes around an EMA. */
export function elderRay(bars: Bar[], period = 13) {
  const e = emaOf(bars.map((b) => b.c), period);
  return {
    bull: bars.map((b, i) => ({ time: b.t, value: r2(b.h - e[i]) })),
    bear: bars.map((b, i) => ({ time: b.t, value: r2(b.l - e[i]) })),
  };
}

/** Commodity Channel Index on the close only (variant input). */
export function hullMA(bars: Bar[], period = 55): Pt[] { return hma(bars, period); }

/** Rolling standard deviation of returns (annualised volatility %). */
export function rollingVolatility(bars: Bar[], period = 20): Pt[] { return historicalVolatility(bars, period); }

/** Chande Momentum Oscillator — bounded momentum −100..100. */
export function cmo(bars: Bar[], period = 14): Pt[] {
  const out: Pt[] = [];
  for (let i = period; i < bars.length; i++) {
    let up = 0, dn = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const d = bars[j].c - bars[j - 1].c;
      if (d > 0) up += d; else dn -= d;
    }
    out.push({ time: bars[i].t, value: r2(up + dn === 0 ? 0 : ((up - dn) / (up + dn)) * 100) });
  }
  return out;
}

/** TSI — True Strength Index, double-smoothed momentum. */
export function tsi(bars: Bar[], fast = 25, slow = 13): Pt[] {
  const pc: number[] = bars.map((b, i) => i === 0 ? 0 : b.c - bars[i - 1].c);
  const f1 = emaOf(pc, fast), s1 = emaOf(f1, slow);
  const aPc = emaOf(pc.map(Math.abs), fast), aS = emaOf(aPc, slow);
  return bars.map((b, i) => ({ time: b.t, value: r2(aS[i] === 0 ? 0 : (s1[i] / aS[i]) * 100) }));
}

/** Squeeze Momentum — close versus Bollinger/Keltner mid-band. */
export function squeezeMomentum(bars: Bar[], bbLen = 20, kcLen = 20): Pt[] {
  const kc = keltner(bars, kcLen, 1.5);
  const kcMap = new Map(kc.upper.map((pp, i) => [pp.time, { u: pp.value, l: kc.lower[i]?.value }]));
  const bb = bollinger(bars, bbLen, 2);
  const bbMap = new Map(bb.upper.map((pp) => [pp.time, pp.value]));
  const out: Pt[] = [];
  for (let i = bbLen - 1; i < bars.length; i++) {
    const bbU = bbMap.get(bars[i].t);
    const k = kcMap.get(bars[i].t);
    const base = bbU != null && k?.u != null ? (bbU + k.u) / 2 : bbU ?? bars[i].c;
    out.push({ time: bars[i].t, value: r2(bars[i].c - base) });
  }
  return out;
}

/** Auto Fib lines from the visible swing (23.6 / 38.2 / 50 / 61.8 / 78.6). */
export function autoFibLevels(bars: Bar[]): Array<{ level: number; price: number }> {
  if (bars.length < 2) return [];
  const hi = Math.max(...bars.map((b) => b.h)), lo = Math.min(...bars.map((b) => b.l));
  return [0.236, 0.382, 0.5, 0.618, 0.786].map((level) => ({ level, price: r2(hi - (hi - lo) * level) }));
}

// Remaining NEPSE-list indicators live in indicators-extra.ts (pure maths).
export * from "./indicators-extra";

export * from "./indicators-extra2";
