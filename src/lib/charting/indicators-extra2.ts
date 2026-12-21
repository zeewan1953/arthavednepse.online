/**
 * Additional indicators (second NEPSE list). Pure maths from loaded bars.
 * Benchmark stats (Beta/Alpha/Correlation/Covariance, relative performance)
 * take the compare symbol bars; the chart passes them only when the user
 * added a Compare symbol, so nothing is invented when no benchmark exists.
 * Items needing breadth/sector/broker/tick/open-interest data are NOT here.
 */
import {
  adx, accumulationDistribution, cmf, fractals, historicalVolatility,
  sma, stdev, supertrend, vwap, zigzag,
  type Bar, type Pt,
} from "./indicators";
import { ttmSqueeze as ttmBase } from "./indicators-extra";

const r2 = (n: number) => Math.round(n * 100) / 100;

function emaRaw(values: number[], period: number): number[] {
  const k = 2 / (period + 1);
  const out: number[] = [];
  let prev = values[0] ?? 0;
  for (let i = 0; i < values.length; i++) {
    prev = i === 0 ? values[0] : values[i] * k + prev * (1 - k);
    out.push(prev);
  }
  return out;
}
function atrRaw(bars: Bar[], period: number): number[] {
  const out: number[] = [];
  let prev = 0;
  for (let i = 1; i < bars.length; i++) {
    const tr = Math.max(bars[i].h - bars[i].l, Math.abs(bars[i].h - bars[i - 1].c), Math.abs(bars[i].l - bars[i - 1].c));
    prev = i <= period ? (prev * (i - 1) + tr) / i : (prev * (period - 1) + tr) / period;
    out.push(prev);
  }
  return out;
}
const closes = (bars: Bar[]) => bars.map((b) => b.c);
function toPts(bars: Bar[], vals: number[], from = 0): Pt[] {
  const out: Pt[] = [];
  vals.forEach((v, i) => { if (i + from < bars.length && Number.isFinite(v)) out.push({ time: bars[i + from].t, value: r2(v) }); });
  return out;
}
function smaRaw(vals: number[], period: number): Array<number | null> {
  const out: Array<number | null> = vals.map(() => null);
  let s = 0;
  vals.forEach((v, i) => { s += v; if (i >= period) s -= vals[i - period]; if (i >= period - 1) out[i] = s / period; });
  return out;
}
function rsiRaw(vals: number[], period: number): Array<number | null> {
  const out: Array<number | null> = vals.map(() => null);
  if (vals.length < period + 1) return out;
  let g = 0, l = 0;
  for (let i = 1; i <= period; i++) { const d = vals[i] - vals[i - 1]; if (d >= 0) g += d; else l -= d; }
  g /= period; l /= period;
  out[period] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
  for (let i = period + 1; i < vals.length; i++) {
    const d = vals[i] - vals[i - 1];
    g = (g * (period - 1) + Math.max(d, 0)) / period;
    l = (l * (period - 1) + Math.max(-d, 0)) / period;
    out[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
  }
  return out;
}
function linRegAt(vals: number[], i: number, period: number) {
  const win = vals.slice(i - period + 1, i + 1);
  const n = win.length;
  const sx = (n * (n - 1)) / 2;
  const sy = win.reduce((a, v) => a + v, 0);
  let sxx = 0, sxy = 0;
  win.forEach((v, j) => { sxx += j * j; sxy += j * v; });
  const denom = n * sxx - sx * sx;
  const slope = denom === 0 ? 0 : (n * sxy - sx * sy) / denom;
  const intercept = (sy - slope * sx) / n;
  const est = intercept + slope * (n - 1);
  const resid = win.map((v, j) => v - (intercept + slope * j));
  const sd = Math.sqrt(resid.reduce((a, v) => a + v * v, 0) / n);
  const mean = sy / n;
  const ssTot = win.reduce((a, v) => a + (v - mean) ** 2, 0);
  const ssRes = resid.reduce((a, v) => a + v * v, 0);
  const r2v = ssTot === 0 ? 0 : 1 - ssRes / ssTot;
  const sxxC = win.reduce((a, _v, j) => a + (j - (n - 1) / 2) ** 2, 0);
  const se = n > 2 && sxxC > 0 ? sd * Math.sqrt(1 / n + ((n - 1) - (n - 1) / 2) ** 2 / sxxC) : sd;
  return { slope, est, sd, r2: r2v, se };
}

/* ── 1. Advanced MAs ── */

/** Zero Lag EMA: EMA of (2*close - lagged EMA). */
export function zlema(bars: Bar[], period = 21): Pt[] {
  const vals = closes(bars);
  const lag = Math.max(1, Math.floor((period - 1) / 2));
  const eLag = emaRaw(vals, lag);
  const adj = vals.map((v, i) => 2 * v - eLag[i]);
  return toPts(bars, emaRaw(adj, period));
}
/** Arnaud Legoux MA (gaussian weights, offset 0.85, sigma 6). */
export function alma(bars: Bar[], period = 9, offset = 0.85, sigma = 6): Pt[] {
  const vals = closes(bars);
  const m = (period - 1) * offset;
  const w: number[] = [];
  let ws = 0;
  for (let i = 0; i < period; i++) { const x = Math.exp(-(((i - m) ** 2) / (2 * sigma * sigma))); w.push(x); ws += x; }
  const out: Pt[] = [];
  for (let i = period - 1; i < bars.length; i++) {
    let s = 0;
    for (let j = 0; j < period; j++) s += vals[i - period + 1 + j] * w[j];
    out.push({ time: bars[i].t, value: r2(s / ws) });
  }
  return out;
}
/** Fractal Adaptive MA (Ehlers). */
export function frama(bars: Bar[], period = 16): Pt[] {
  const vals = closes(bars);
  const out: number[] = vals.map(() => NaN);
  let prev = vals[0] ?? 0;
  const half = Math.floor(period / 2);
  for (let i = period - 1; i < vals.length; i++) {
    const win = vals.slice(i - period + 1, i + 1);
    const n1 = (win[half] - win[0]) !== 0 ? Math.abs(win[half] - win[0]) : 1e-9;
    const n2 = Math.abs(win[period - 1] - win[half]) || 1e-9;
    const n3 = Math.abs(win[period - 1] - win[0]) || 1e-9;
    const d = (Math.log(n1 + n2) - Math.log(n3)) / Math.log(2);
    const alpha = Math.exp(-4.6 * (d - 1));
    prev = alpha * vals[i] + (1 - alpha) * prev;
    if (i === period - 1) prev = vals[i];
    out[i] = prev;
  }
  return toPts(bars, out);
}
/** Variable Index Dynamic Average (CMO-scaled EMA). */
export function vidya(bars: Bar[], period = 14): Pt[] {
  const vals = closes(bars);
  const mom = smaRaw(vals, period);
  const out: number[] = vals.map(() => NaN);
  let prev = vals[0] ?? 0;
  const k = 2 / (period + 1);
  for (let i = period; i < vals.length; i++) {
    const win = vals.slice(i - period + 1, i + 1);
    let up = 0, dn = 0;
    for (let j = 1; j < win.length; j++) { const d = win[j] - win[j - 1]; if (d >= 0) up += d; else dn -= d; }
    const cmo = up + dn === 0 ? 0 : ((up - dn) / (up + dn)) * 100;
    const alpha = k * Math.abs(cmo / 100);
    prev = prev + alpha * (vals[i] - prev);
    out[i] = prev;
  }
  return toPts(bars, out);
}
/** Least Squares MA (regression line value at the last bar). */
export function lsma(bars: Bar[], period = 25): Pt[] {
  const vals = closes(bars);
  const out: Pt[] = [];
  for (let i = period - 1; i < bars.length; i++) out.push({ time: bars[i].t, value: r2(linRegAt(vals, i, period).est) });
  return out;
}
/** Triangular MA = SMA of SMA. */
export function tma(bars: Bar[], period = 20): Pt[] {
  const half = Math.max(1, Math.ceil(period / 2));
  const s1 = smaRaw(closes(bars), half).map((v) => v ?? 0);
  const fake = s1.map((v, i) => ({ t: bars[i].t, o: v, h: v, l: v, c: v, v: 0 }));
  return sma(fake, half);
}
/** Displaced MA: SMA shifted forward by `displacement` bars. */
export function dma(bars: Bar[], period = 20, displacement = 5): Pt[] {
  const vals = closes(bars);
  const smaSer = smaRaw(vals, period);
  const out: Pt[] = [];
  for (let i = 0; i < bars.length; i++) {
    const k = i - displacement;
    if (k < 0) continue;
    const v = smaSer[k];
    if (v != null) out.push({ time: bars[i].t, value: r2(v) });
  }
  return out;
}
/** Smoothed MA (SMMA): seed SMA, then Wilder recursion. */
export function smma(bars: Bar[], period = 14): Pt[] {
  const vals = closes(bars);
  const out: number[] = vals.map(() => NaN);
  if (vals.length < period) return [];
  let s = vals.slice(0, period).reduce((a, v) => a + v, 0) / period;
  out[period - 1] = s;
  for (let i = period; i < vals.length; i++) { s = (s * (period - 1) + vals[i]) / period; out[i] = s; }
  return toPts(bars, out);
}
/** Relative MA (RMA = Wilder smoothing, seeded with SMA). */
export function rma(bars: Bar[], period = 14): Pt[] { return smma(bars, period); }
/** MA Ribbon: EMA 5/10/20/30/50/100 lines. */
export function maRibbon(bars: Bar[]): Array<{ label: string; pts: Pt[] }> {
  return [5, 10, 20, 30, 50, 100].map((p) => {
    const e = emaRaw(closes(bars), p);
    return { label: `EMA${p}`, pts: toPts(bars, e, 0).filter((pt, i) => i >= p - 1 || p === 5) };
  });
}

/* ── 2. Advanced trend ── */

/** Trend Intensity Index: % of last n bars above SMA(125) scaled 0-100 centre 50. */
export function tii(bars: Bar[], period = 60): Pt[] {
  const vals = closes(bars);
  const base = smaRaw(vals, 125);
  const out: Pt[] = [];
  for (let i = 124; i < bars.length; i++) {
    const win = bars.slice(Math.max(0, i - period + 1), i + 1);
    let above = 0, cnt = 0;
    win.forEach((b, j) => { const idx = i - win.length + 1 + j; const bv = base[idx]; if (bv != null) { cnt++; if (b.c > bv) above++; } });
    if (cnt) out.push({ time: bars[i].t, value: r2((above / cnt) * 100) });
  }
  return out;
}
/** Aroon Oscillator = Aroon Up - Aroon Down. */
export function aroonOsc(bars: Bar[], period = 14): Pt[] {
  const up: Pt[] = [], dn: Pt[] = [];
  for (let i = period; i < bars.length; i++) {
    const win = bars.slice(i - period, i + 1);
    const hiIdx = win.reduce((bi, b, j) => (b.h > bars[bi].h ? i - period + j : bi), i - period);
    const loIdx = win.reduce((bi, b, j) => (b.l < bars[bi].l ? i - period + j : bi), i - period);
    up.push({ time: bars[i].t, value: ((i - hiIdx) / period) * 100 });
    dn.push({ time: bars[i].t, value: ((i - loIdx) / period) * 100 });
  }
  const m = new Map(dn.map((p) => [p.time, p.value]));
  return up.map((p) => ({ time: p.time, value: r2(p.value - (m.get(p.time) ?? 0)) }));
}
/** Schaff Trend Cycle (0-100 via stochastic of MACD histogram, double smoothed). */
export function stc(bars: Bar[], fast = 23, slow = 50): Pt[] {
  const vals = closes(bars);
  const f = emaRaw(vals, fast), s = emaRaw(vals, slow);
  const macdLine = vals.map((_, i) => f[i] - s[i]);
  const stochOf = (series: number[], period: number): number[] => {
    const out: number[] = series.map(() => 50);
    for (let i = 0; i < series.length; i++) {
      const win = series.slice(Math.max(0, i - period + 1), i + 1);
      const hh = Math.max(...win), ll = Math.min(...win);
      out[i] = hh === ll ? 50 : ((series[i] - ll) / (hh - ll)) * 100;
    }
    return out;
  };
  let v = stochOf(macdLine, 10);
  v = emaRaw(v, 3);
  const k2 = stochOf(v, 10);
  return toPts(bars, emaRaw(k2, 3));
}
/** Trend Trigger Factor (two lookbacks summed). */
export function ttf(bars: Bar[], period = 15): Pt[] {
  const out: Pt[] = [];
  for (let i = period * 2; i < bars.length; i++) {
    const comp = (len: number) => {
      const win = bars.slice(i - len + 1, i + 1);
      const hh = Math.max(...win.map((b) => b.h)), ll = Math.min(...win.map((b) => b.l));
      const lc = bars[i - len + 1].c;
      const sumLC = win.reduce((a, b) => a + b.l, 0);
      const sumHC = win.reduce((a, b) => a + b.c, 0);
      const num = hh - lc + ll - bars[i - len + 1].c;
      const den = sumLC === 0 ? 1 : sumHC;
      return (num / den) * 100;
    };
    out.push({ time: bars[i].t, value: r2(comp(period) + comp(period)) });
  }
  return out;
}
/** Elder Impulse: 1 up (price > EMA13 & MACD up), -1 down, 0 neutral. */
export function elderImpulse(bars: Bar[]): Pt[] {
  const vals = closes(bars);
  const e = emaRaw(vals, 13);
  const f = emaRaw(vals, 12), s = emaRaw(vals, 26);
  const hist = vals.map((_, i) => f[i] - s[i]);
  const sig = emaRaw(hist, 9);
  return bars.map((b, i) => ({ time: b.t, value: i === 0 ? 0 : (b.c > e[i] && hist[i] > sig[i] ? 1 : b.c < e[i] && hist[i] < sig[i] ? -1 : 0) }));
}
/** Chande Kroll Stop (ATR stop lines, long/short). */
export function chandeKroll(bars: Bar[], period = 10, mult = 2, atrPeriod = 14): { long: Pt[]; short: Pt[] } {
  const a = atrRaw(bars, atrPeriod);
  const long: Pt[] = [], short: Pt[] = [];
  const rawL: number[] = [], rawS: number[] = [];
  for (let i = 0; i < bars.length; i++) {
    if (i < period || i < 1) { rawL.push(NaN); rawS.push(NaN); continue; }
    const win = bars.slice(i - period + 1, i + 1);
    const av = a[i - 1] ?? 0;
    rawL.push(Math.max(...win.map((b) => b.h)) - mult * av);
    rawS.push(Math.min(...win.map((b) => b.l)) + mult * av);
  }
  const smL = emaRaw(rawL.map((v) => (Number.isFinite(v) ? v : 0)), 3);
  const smS = emaRaw(rawS.map((v) => (Number.isFinite(v) ? v : 0)), 3);
  bars.forEach((b, i) => { if (Number.isFinite(rawL[i])) { long.push({ time: b.t, value: r2(smL[i]) }); short.push({ time: b.t, value: r2(smS[i]) }); } });
  return { long, short };
}
/** Gann Hi-Lo Activator: sqrt(SMA(high) * SMA(low)) line. */
export function gannHiLo(bars: Bar[], period = 10): Pt[] {
  const hi = smaRaw(bars.map((b) => b.h), period);
  const lo = smaRaw(bars.map((b) => b.l), period);
  const out: Pt[] = [];
  bars.forEach((b, i) => { if (hi[i] != null && lo[i] != null) out.push({ time: b.t, value: r2(Math.sqrt(Math.max(0, hi[i]! * lo[i]!))) }); });
  return out;
}
/** SSL Channel: SMA(high) / SMA(low) lines. */
export function sslChannel(bars: Bar[], period = 10): { high: Pt[]; low: Pt[] } {
  const hi = smaRaw(bars.map((b) => b.h), period);
  const lo = smaRaw(bars.map((b) => b.l), period);
  const high: Pt[] = [], low: Pt[] = [];
  bars.forEach((b, i) => { if (hi[i] != null) high.push({ time: b.t, value: r2(hi[i]!) }); if (lo[i] != null) low.push({ time: b.t, value: r2(lo[i]!) }); });
  return { high, low };
}
/** HalfTrend (ATR half-trend line). */
export function halfTrend(bars: Bar[], period = 14, mult = 2): Pt[] {
  const a = atrRaw(bars, period);
  const out: Pt[] = [];
  let ma = 0, trend = 1, hi = -Infinity, lo = Infinity;
  for (let i = 1; i < bars.length; i++) {
    const av = a[i - 1] ?? 0;
    if (trend === 1) { hi = Math.max(hi, bars[i].h); if (bars[i].c < hi - mult * av) { trend = -1; lo = bars[i].l; ma = hi - mult * av; } else ma = Math.max(hi - mult * av, ma || hi - mult * av); }
    else { lo = Math.min(lo, bars[i].l); if (bars[i].c > lo + mult * av) { trend = 1; hi = bars[i].h; ma = lo + mult * av; } else ma = Math.min(lo + mult * av, ma || lo + mult * av); }
    out.push({ time: bars[i].t, value: r2(ma) });
  }
  return out;
}
/** Trend Magic: ATR supertrend-style band (10, 3). */
export function trendMagic(bars: Bar[]): { up: Pt[]; down: Pt[] } { return supertrend(bars, 10, 3); }
/** Ehlers Super Smoother (2-pole). */
export function superSmoother(bars: Bar[], period = 10): Pt[] {
  const vals = closes(bars);
  const out: number[] = [];
  const a1 = Math.exp((-1.414 * Math.PI) / period);
  const b1 = 2 * a1 * Math.cos((1.414 * Math.PI) / period);
  const c2 = b1, c3 = -a1 * a1;
  const c1 = 1 - c2 - c3;
  vals.forEach((v, i) => {
    const prev = out[i - 1] ?? v;
    const prev2 = out[i - 2] ?? v;
    out.push(c1 * v + c2 * prev + c3 * prev2);
  });
  return toPts(bars, out);
}
/** Coral Trend (double-EMA composite, 23 smoothed). */
export function coral(bars: Bar[], period = 23): Pt[] {
  const vals = closes(bars);
  const e1 = emaRaw(vals, period);
  const src = vals.map((v, i) => 2 * e1[i] - emaRaw(e1, period)[i]);
  const e2 = emaRaw(src, period);
  const src2 = src.map((v, i) => 2 * e2[i] - emaRaw(e2, period)[i]);
  return toPts(bars, emaRaw(src2, Math.max(2, Math.round(period / 2))));
}
/** SMI Ergodic: (price - EMA50) / EMA(|price-EMA50|) * 100, smoothed. */
export function smiErgodic(bars: Bar[], period = 50): Pt[] {
  const vals = closes(bars);
  const e = emaRaw(vals, period);
  const dev = vals.map((v, i) => v - e[i]);
  const absDev = emaRaw(dev.map(Math.abs), period);
  const raw = vals.map((_, i) => (absDev[i] === 0 ? 0 : (dev[i] / absDev[i]) * 100));
  return toPts(bars, emaRaw(raw, 5));
}
/** Range Filter: source +/- smoothed ATR band (filter line). */
export function rangeFilter(bars: Bar[], period = 14, mult = 3): { filter: Pt[]; upper: Pt[]; lower: Pt[] } {
  const a = atrRaw(bars, period);
  const rng = emaRaw(bars.map((_, i) => (a[i - 1] ?? 0) * mult), 100);
  const filter: Pt[] = [], upper: Pt[] = [], lower: Pt[] = [];
  let prev = bars[0]?.c ?? 0;
  bars.forEach((b, i) => {
    const r = rng[i] ?? 0;
    if (b.c > prev + r) prev = b.c - r;
    else if (b.c < prev - r) prev = b.c + r;
    else prev = prev;
    filter.push({ time: b.t, value: r2(prev) });
    upper.push({ time: b.t, value: r2(prev + r) });
    lower.push({ time: b.t, value: r2(prev - r) });
  });
  return { filter, upper, lower };
}
/** QQE: smoothed RSI + signal + histogram. */
export function qqe(bars: Bar[], rsiPeriod = 14): { qqe: Pt[]; signal: Pt[]; hist: Pt[] } {
  const r = rsiRaw(closes(bars), rsiPeriod).map((v) => v ?? 50);
  const fast = emaRaw(r, 5);
  const slow = emaRaw(r, 4.236);
  const hist = fast.map((v, i) => v - slow[i]);
  return { qqe: toPts(bars, fast), signal: toPts(bars, slow), hist: toPts(bars, hist) };
}
/** MOST moving stop (SMA +/- ATR trailing). */
export function mostStop(bars: Bar[], period = 10, mult = 3): Pt[] {
  const vals = closes(bars);
  const base = smaRaw(vals, period).map((v) => v ?? vals[0] ?? 0);
  const a = atrRaw(bars, period);
  const out: Pt[] = [];
  let stop = 0, up = true;
  for (let i = period; i < bars.length; i++) {
    const av = a[i - 1] ?? 0;
    const hiBand = base[i] + mult * av;
    const loBand = base[i] - mult * av;
    if (i === period) { stop = loBand; up = true; }
    else if (up) { stop = Math.max(loBand, stop); if (bars[i].c < stop) { up = false; stop = hiBand; } }
    else { stop = Math.min(hiBand, stop); if (bars[i].c > stop) { up = true; stop = loBand; } }
    out.push({ time: bars[i].t, value: r2(stop) });
  }
  return out;
}
/** Vertical Horizontal Filter (0-100). */
export function vhf(bars: Bar[], period = 28): Pt[] {
  const out: Pt[] = [];
  for (let i = period - 1; i < bars.length; i++) {
    const win = bars.slice(i - period + 1, i + 1);
    const hh = Math.max(...win.map((b) => b.h)), ll = Math.min(...win.map((b) => b.l));
    let sum = 0;
    for (let j = 1; j < win.length; j++) sum += Math.abs(win[j].c - win[j - 1].c);
    out.push({ time: bars[i].t, value: r2(sum === 0 ? 0 : ((hh - ll) / sum) * 100) });
  }
  return out;
}

/* ── 3. Advanced momentum ── */

/** Connors RSI: RSI(3) + RSI(streak,2) + ROC percentile (rank in 100). */
export function connorsRsi(bars: Bar[]): Pt[] {
  const vals = closes(bars);
  const r3 = rsiRaw(vals, 3).map((v) => v ?? 50);
  const streak: number[] = [0];
  for (let i = 1; i < vals.length; i++) {
    const d = vals[i] - vals[i - 1];
    streak.push(d > 0 ? (streak[i - 1] > 0 ? streak[i - 1] + 1 : 1) : d < 0 ? (streak[i - 1] < 0 ? streak[i - 1] - 1 : -1) : 0);
  }
  const rStreak = rsiRaw(streak.map(Math.abs), 2).map((v) => v ?? 50);
  const roc: number[] = vals.map((_, i) => (i > 0 && vals[i - 1] ? ((vals[i] - vals[i - 1]) / vals[i - 1]) * 100 : 0));
  const out: Pt[] = [];
  for (let i = 100; i < vals.length; i++) {
    const win = roc.slice(i - 99, i + 1).sort((x, y) => x - y);
    const rank = (win.filter((v) => v <= roc[i]).length / 100) * 100;
    out.push({ time: bars[i].t, value: r2((r3[i] + rStreak[i] + rank) / 3) });
  }
  return out;
}
/** Relative Momentum Index (10,5): position of close vs its momentum line. */
export function rmi(bars: Bar[], period = 10, mom = 5): Pt[] {
  const out: Pt[] = [];
  for (let i = Math.max(period, mom); i < bars.length; i++) {
    const ref = bars[i].c - bars[i - mom].c;
    const win: number[] = [];
    for (let j = i - period + 1; j <= i; j++) win.push(bars[j].c - bars[j - mom].c >= ref ? 1 : 0);
    out.push({ time: bars[i].t, value: r2((win.reduce((a, v) => a + v, 0) / win.length) * 100) });
  }
  return out;
}
/** Fisher Transform of the normalized close. */
export function fisherTransform(bars: Bar[], period = 10): Pt[] {
  const out: Pt[] = [];
  let x1 = 0, x2 = 0;
  for (let i = period - 1; i < bars.length; i++) {
    const win = bars.slice(i - period + 1, i + 1).map((b) => b.c);
    const hh = Math.max(...win), ll = Math.min(...win);
    const x = hh === ll ? 0 : Math.max(-0.999, Math.min(0.999, 2 * ((bars[i].c - ll) / (hh - ll) - 0.5)));
    x1 = 0.33 * x + 0.67 * x1;
    x2 = 0.33 * x1 + 0.67 * x2;
    const f = 0.5 * Math.log((1 + x2) / (1 - x2));
    out.push({ time: bars[i].t, value: r2(f) });
  }
  return out;
}
/** Stochastic Momentum Index (SMI): k/d of (close - mid of HH/LL). */
export function smi(bars: Bar[], period = 14): { k: Pt[]; d: Pt[] } {
  const raw: number[] = [];
  for (let i = 0; i < bars.length; i++) {
    if (i < period - 1) { raw.push(0); continue; }
    const win = bars.slice(i - period + 1, i + 1);
    const hh = Math.max(...win.map((b) => b.h)), ll = Math.min(...win.map((b) => b.l));
    const mid = (hh + ll) / 2;
    raw.push(hh === ll ? 0 : ((bars[i].c - mid) / ((hh - ll) / 2)) * 50);
  }
  const k = emaRaw(emaRaw(raw, 3), 3);
  const d = emaRaw(k, 3);
  return { k: toPts(bars, k), d: toPts(bars, d) };
}
/** Qstick: SMA of (close - open). */
export function qstick(bars: Bar[], period = 14): Pt[] {
  const fake = bars.map((b) => ({ t: b.t, o: 0, h: 0, l: 0, c: b.c - b.o, v: 0 }));
  return sma(fake, period);
}
/** Know Sure Thing (KST) + signal. */
export function kst(bars: Bar[]): { line: Pt[]; signal: Pt[] } {
  const vals = closes(bars);
  const roc = (n: number) => vals.map((v, i) => (i >= n && vals[i - n] ? ((v - vals[i - n]) / vals[i - n]) * 100 : 0));
  const smooth = (x: number[], n: number) => smaRaw(x, n).map((v) => v ?? 0);
  const r1 = smooth(roc(10), 10), r2v = smooth(roc(15), 10), r3 = smooth(roc(20), 10), r4 = smooth(roc(30), 15);
  const line = vals.map((_, i) => r1[i] + 2 * r2v[i] + 3 * r3[i] + 4 * r4[i]);
  const sig = smaRaw(line, 9).map((v) => v ?? 0);
  return { line: toPts(bars, line), signal: toPts(bars, sig) };
}
/** Coppock Curve: ROC(14)+ROC(11) weighted, EMA(10). */
export function coppock(bars: Bar[]): Pt[] {
  const vals = closes(bars);
  const roc = (n: number, i: number) => (i >= n && vals[i - n] ? ((vals[i] - vals[i - n]) / vals[i - n]) * 100 : 0);
  const raw = vals.map((_, i) => roc(14, i) + roc(11, i));
  return toPts(bars, emaRaw(raw, 10));
}
/** Price Momentum Oscillator (double-EMA normalized ROC). */
export function pmo(bars: Bar[], period = 35): Pt[] {
  const vals = closes(bars);
  const roc = vals.map((v, i) => (i > 0 && vals[i - 1] ? ((v - vals[i - 1]) / vals[i - 1]) * 100 : 0));
  const e1 = emaRaw(roc, period);
  const e2 = emaRaw(e1, period);
  return toPts(bars, e2);
}
/** Laguerre RSI (gamma 0.5). */
export function laguerreRsi(bars: Bar[], gamma = 0.5): Pt[] {
  const vals = closes(bars);
  const out: Pt[] = [];
  let l0 = vals[0] ?? 0, l1 = l0, l2 = l0, l3 = l0;
  vals.forEach((v, i) => {
    if (i === 0) return;
    const a0 = gamma * v + (1 - gamma) * l0;
    const a1 = -gamma * a0 + l0 + gamma * l1 + (1 - gamma) * l1;
    const a2 = -gamma * a1 + l1 + gamma * l2 + (1 - gamma) * l2;
    const a3 = -gamma * a2 + l2 + gamma * l3 + (1 - gamma) * l3;
    const up = Math.max(a0 - a1, 0) + Math.max(a1 - a2, 0) + Math.max(a2 - a3, 0);
    const dn = Math.max(a1 - a0, 0) + Math.max(a2 - a1, 0) + Math.max(a3 - a2, 0);
    l0 = a0; l1 = a1; l2 = a2; l3 = a3;
    out.push({ time: bars[i].t, value: r2(up + dn === 0 ? 50 : (up / (up + dn)) * 100) });
  });
  return out;
}
/** Inertia: RSI applied to the RSI series. */
export function inertia(bars: Bar[], period = 14): Pt[] {
  const r = rsiRaw(closes(bars), period).map((v) => v ?? 50);
  return toPts(bars, rsiRaw(r, period).map((v) => v ?? 50));
}
/** Twiggs Momentum: RSI-style smoothed up/down changes (25). */
export function twiggsMomentum(bars: Bar[], period = 14): Pt[] {
  const vals = closes(bars);
  const diffs = vals.map((v, i) => (i === 0 ? 0 : v - vals[i - 1]));
  const up = emaRaw(diffs.map((d) => Math.max(d, 0)), period);
  const dn = emaRaw(diffs.map((d) => Math.max(-d, 0)), period);
  return toPts(bars, vals.map((_, i) => (up[i] + dn[i] === 0 ? 50 : (up[i] / (up[i] + dn[i])) * 100)));
}
/** Chande Forecast Oscillator: signed R-squared (%) * 100 scale. */
export function chandeForecast(bars: Bar[], period = 20): Pt[] {
  const vals = closes(bars);
  const out: Pt[] = [];
  for (let i = period - 1; i < bars.length; i++) {
    const lr = linRegAt(vals, i, period);
    out.push({ time: bars[i].t, value: r2(Math.sign(lr.slope) * lr.r2 * 100) });
  }
  return out;
}
/** Balance of Power: EMA of (close-open)/(high-low). */
export function balanceOfPower(bars: Bar[], period = 14): Pt[] {
  const raw = bars.map((b) => (b.h === b.l ? 0 : (b.c - b.o) / (b.h - b.l)));
  return toPts(bars, emaRaw(raw, period).map((v) => v * 100));
}

/* ── 4. Advanced volume ── */

/** Positive Volume Index (rises only when volume increases). */
export function pvi(bars: Bar[]): Pt[] {
  let total = 100;
  return bars.map((b, i) => {
    if (i > 0 && b.v > bars[i - 1].v && bars[i - 1].c) total += total * ((b.c - bars[i - 1].c) / bars[i - 1].c);
    return { time: b.t, value: r2(total) };
  });
}
/** Volume Price Trend: cumulative volume * % change. */
export function vpt(bars: Bar[]): Pt[] {
  let total = 0;
  return bars.map((b, i) => {
    if (i > 0 && bars[i - 1].c) total += b.v * ((b.c - bars[i - 1].c) / bars[i - 1].c);
    return { time: b.t, value: r2(total) };
  });
}
/** Twiggs Money Flow (CMF over 21 bars). */
export function twiggsMoneyFlow(bars: Bar[]): Pt[] { return cmf(bars, 21); }
/** Demand Index (Syverud-style pressure, fast/slow EMA difference). */
export function demandIndex(bars: Bar[]): Pt[] {
  const raw = bars.map((b) => {
    const r = b.h - b.l;
    if (r === 0) return 0;
    const buy = Math.max(b.c - Math.min(b.o, b.l), 0);
    const sell = Math.max(Math.max(b.o, b.h) - b.c, 0);
    return ((buy - sell) / r) * b.v;
  });
  const f = emaRaw(raw, 4), s = emaRaw(raw, 80);
  return toPts(bars, f.map((v, i) => v - s[i]));
}
/** Relative Volume at Time: intraday bars vs same minute-of-session average; daily = RVOL. */
export function rvolAtTime(bars: Bar[], period = 20): Pt[] {
  const isIntra = bars.length > 1 && bars[1].t - bars[0].t < 86400;
  if (!isIntra) {
    const out: Pt[] = [];
    for (let i = period - 1; i < bars.length; i++) {
      const avg = bars.slice(i - period + 1, i + 1).reduce((a, b) => a + b.v, 0) / period;
      if (avg > 0) out.push({ time: bars[i].t, value: r2(bars[i].v / avg) });
    }
    return out;
  }
  const keyOf = (t: number) => { const d = new Date((t + 20700) * 1000); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
  const sum = new Map<number, number>(), cnt = new Map<number, number>();
  for (const b of bars) { const k = keyOf(b.t); sum.set(k, (sum.get(k) ?? 0) + b.v); cnt.set(k, (cnt.get(k) ?? 0) + 1); }
  return bars.map((b) => {
    const k = keyOf(b.t);
    const avg = (sum.get(k) ?? 0) / Math.max(1, cnt.get(k) ?? 1);
    return { time: b.t, value: r2(avg > 0 ? b.v / avg : 1) };
  });
}
/** Up/Down Volume Ratio (14): SMA up-volume / SMA down-volume by bar direction. */
export function upDownVolRatio(bars: Bar[], period = 14): Pt[] {
  const upV = smaRaw(bars.map((b) => (b.c >= b.o ? b.v : 0)), period);
  const dnV = smaRaw(bars.map((b) => (b.c < b.o ? b.v : 0)), period);
  const out: Pt[] = [];
  bars.forEach((b, i) => { if (upV[i] != null && dnV[i] != null && dnV[i]! > 0) out.push({ time: b.t, value: r2(upV[i]! / dnV[i]!) }); });
  return out;
}
/** VWAP Oscillator: (close - VWAP) / VWAP * 100. */
export function vwapOscillator(bars: Bar[]): Pt[] {
  const v = vwap(bars);
  const m = new Map(v.map((p) => [p.time, p.value]));
  return bars.filter((b) => m.has(b.t)).map((b) => ({ time: b.t, value: r2(((b.c - m.get(b.t)!) / m.get(b.t)!) * 100) }));
}
/** Intraday Intensity Index: cumulative signed volume by bar position. */
export function intradayIntensity(bars: Bar[]): Pt[] {
  let total = 0;
  return bars.map((b) => {
    const r = b.h - b.l;
    total += r === 0 ? 0 : ((2 * b.c - b.h - b.l) / r) * b.v;
    return { time: b.t, value: r2(total) };
  });
}
/** Volume Imbalance markers: thin profile bins between heavy bins. */
export function volumeImbalances(bars: Bar[]): Array<{ time: number; price: number }> {
  const hi = Math.max(...bars.map((b) => b.h)), lo = Math.min(...bars.map((b) => b.l));
  if (!(hi > lo) || bars.length < 10) return [];
  const bins = 24, w = (hi - lo) / bins;
  const vols = new Array(bins).fill(0);
  for (const b of bars) {
    const idx = Math.min(bins - 1, Math.max(0, Math.floor((((b.h + b.l + b.c) / 3) - lo) / w)));
    vols[idx] += b.v;
  }
  const avg = vols.reduce((a, v) => a + v, 0) / bins || 1;
  const last = bars[bars.length - 1];
  const out: Array<{ time: number; price: number }> = [];
  for (let i = 1; i < bins - 1; i++) {
    if (vols[i] < avg * 0.3 && vols[i - 1] > avg * 1.5 && vols[i + 1] > avg * 1.5) {
      out.push({ time: last.t, price: r2(lo + (i + 0.5) * w) });
    }
  }
  return out;
}

/* ── 5. Advanced volatility ── */

/** Choppiness Index (0-100). */
export function choppiness(bars: Bar[], period = 14): Pt[] {
  const out: Pt[] = [];
  for (let i = period - 1; i < bars.length; i++) {
    const win = bars.slice(i - period + 1, i + 1);
    const hh = Math.max(...win.map((b) => b.h)), ll = Math.min(...win.map((b) => b.l));
    let sum = 0;
    win.forEach((b, j) => { const prev = j === 0 && i - period >= 0 ? bars[i - period].c : win[j - 1]?.c ?? b.c; sum += Math.max(b.h - b.l, Math.abs(b.h - prev), Math.abs(b.l - prev)); });
    out.push({ time: bars[i].t, value: r2(hh === ll || sum === 0 ? 50 : (100 * Math.log10(sum / (hh - ll))) / Math.log10(period)) });
  }
  return out;
}
/** Relative Volatility Index: RSI of rolling close stdev. */
export function relVolIndex(bars: Bar[], period = 14): Pt[] {
  const sd = smaRaw(closes(bars).map((_, i) => {
    const win = closes(bars).slice(Math.max(0, i - period + 1), i + 1);
    const m = win.reduce((a, v) => a + v, 0) / win.length;
    return Math.sqrt(win.reduce((a, v) => a + (v - m) ** 2, 0) / win.length);
  }), 1).map((v) => v ?? 0);
  return toPts(bars, rsiRaw(sd, period).map((v) => v ?? 50));
}
/** Chaikin Volatility: % change of EMA(ATR). */
export function chaikinVolatility(bars: Bar[], period = 10): Pt[] {
  const a = emaRaw(bars.map((_, i) => (atrRaw(bars, 10)[i - 1] ?? 0)), period);
  const out: Pt[] = [];
  for (let i = period; i < bars.length; i++) {
    if (a[i - period] > 0) out.push({ time: bars[i].t, value: r2(((a[i] - a[i - period]) / a[i - period]) * 100) });
  }
  return out;
}
/** Ulcer Index (drawdown depth from rolling highs). */
export function ulcerIndex(bars: Bar[], period = 14): Pt[] {
  const out: Pt[] = [];
  for (let i = period - 1; i < bars.length; i++) {
    const win = bars.slice(i - period + 1, i + 1);
    let mx = -Infinity;
    let s = 0;
    for (const b of win) { mx = Math.max(mx, b.c); s += ((b.c - mx) / mx) ** 2 * 10000; }
    out.push({ time: bars[i].t, value: r2(Math.sqrt(s / win.length)) });
  }
  return out;
}
/** Mass Index (Ehlers range-ratio sum). */
export function massIndex(bars: Bar[]): Pt[] {
  const ranges = bars.map((b, i) => (i === 0 ? b.h - b.l : Math.max(b.h - b.l, Math.abs(b.h - bars[i - 1].c), Math.abs(b.l - bars[i - 1].c))));
  const e1 = emaRaw(ranges, 9);
  const e2 = emaRaw(e1, 9);
  const ratio = ranges.map((_, i) => (e2[i] === 0 ? 0 : e1[i] / e2[i]));
  const sm = smaRaw(ratio, 25);
  const sums = sm.map((v) => (v == null ? 0 : v * 25));
  return toPts(bars, sums);
}
/** Historical Volatility Percentile (rank of HV20 within its last 100 values). */
export function hvPercentile(bars: Bar[], period = 20): Pt[] {
  const hv = historicalVolatility(bars, period);
  const out: Pt[] = [];
  hv.forEach((p, i) => {
    const win = hv.slice(Math.max(0, i - 99), i + 1).map((x) => x.value);
    out.push({ time: p.time, value: r2((win.filter((v) => v <= p.value).length / win.length) * 100) });
  });
  return out;
}
/** Volatility Quality Index: stdev * sqrt(ADX). */
export function volQuality(bars: Bar[], period = 20): Pt[] {
  const sd = stdev(bars, period);
  const dx = adx(bars, 14).adx;
  const m = new Map(dx.map((p) => [p.time, p.value]));
  return sd.filter((p) => m.has(p.time)).map((p) => ({ time: p.time, value: r2(p.value * Math.sqrt(Math.max(m.get(p.time)!, 0))) }));
}
/** STARC Bands: SMA +/- ATR. */
export function starcBands(bars: Bar[], period = 20, atrPeriod = 14, mult = 1): { mid: Pt[]; upper: Pt[]; lower: Pt[] } {
  const mid = sma(bars, period);
  const a = atrRaw(bars, atrPeriod);
  const am = new Map(bars.slice(1).map((b, i) => [b.t, a[i]]));
  const upper: Pt[] = [], lower: Pt[] = [];
  for (const p of mid) { const av = am.get(p.time); if (av == null) continue; upper.push({ time: p.time, value: r2(p.value + mult * av) }); lower.push({ time: p.time, value: r2(p.value - mult * av) }); }
  return { mid, upper, lower };
}
/** Projection Bands: regression projection +/- 2*SE at +period bars out. */
export function projBands(bars: Bar[], period = 20, mult = 2): { mid: Pt[]; upper: Pt[]; lower: Pt[] } {
  const vals = closes(bars);
  const mid: Pt[] = [], upper: Pt[] = [], lower: Pt[] = [];
  for (let i = period - 1; i < bars.length; i++) {
    const lr = linRegAt(vals, i, period);
    const slope = lr.slope;
    const proj = lr.est + slope * period;
    mid.push({ time: bars[i].t, value: r2(proj) });
    upper.push({ time: bars[i].t, value: r2(proj + mult * lr.se) });
    lower.push({ time: bars[i].t, value: r2(proj - mult * lr.se) });
  }
  return { mid, upper, lower };
}
/** Fractal Chaos Bands: SMA +/- 2*ATR (chaos-scaled width). */
export function chaosBands(bars: Bar[], period = 20): { mid: Pt[]; upper: Pt[]; lower: Pt[] } {
  return starcBands(bars, period, 14, 2);
}
/** Standard Error Bands: SMA +/- 2 * regression SE. */
export function seBands(bars: Bar[], period = 20, mult = 2): { mid: Pt[]; upper: Pt[]; lower: Pt[] } {
  const vals = closes(bars);
  const mid: Pt[] = [], upper: Pt[] = [], lower: Pt[] = [];
  for (let i = period - 1; i < bars.length; i++) {
    const lr = linRegAt(vals, i, period);
    const m = smaRaw(vals, period)[i] ?? lr.est;
    mid.push({ time: bars[i].t, value: r2(m) });
    upper.push({ time: bars[i].t, value: r2(m + mult * lr.se) });
    lower.push({ time: bars[i].t, value: r2(m - mult * lr.se) });
  }
  return { mid, upper, lower };
}
/** Volatility Ratio: ATR / SMA(ATR). */
export function volRatio(bars: Bar[], period = 14): Pt[] {
  const a = atrRaw(bars, period);
  const avg = smaRaw(a, 50);
  const out: Pt[] = [];
  bars.slice(1).forEach((b, i) => { if (avg[i] && avg[i]! > 0) out.push({ time: b.t, value: r2(a[i] / avg[i]!) }); });
  return out;
}
/** Garman-Klass volatility (% annualised). */
export function garmanKlass(bars: Bar[], period = 20): Pt[] {
  const raw = bars.map((b) => {
    if (b.o <= 0 || b.l <= 0 || b.c <= 0) return 0;
    const hl = Math.log(b.h / b.l);
    const co = Math.log(b.c / b.o);
    return 0.5 * hl * hl - (2 * Math.log(2) - 1) * co * co;
  });
  const sm = smaRaw(raw, period);
  const out: Pt[] = [];
  bars.forEach((b, i) => { if (sm[i] != null && sm[i]! > 0) out.push({ time: b.t, value: r2(Math.sqrt(sm[i]!) * Math.sqrt(252) * 100) }); });
  return out;
}
/** Parkinson volatility (% annualised). */
export function parkinsonVol(bars: Bar[], period = 20): Pt[] {
  const raw = bars.map((b) => (b.l > 0 ? Math.log(b.h / b.l) ** 2 / (4 * Math.log(2)) : 0));
  const sm = smaRaw(raw, period);
  const out: Pt[] = [];
  bars.forEach((b, i) => { if (sm[i] != null && sm[i]! > 0) out.push({ time: b.t, value: r2(Math.sqrt(sm[i]!) * Math.sqrt(252) * 100) }); });
  return out;
}
/** Yang-Zhang volatility (% annualised). */
export function yangZhang(bars: Bar[], period = 20): Pt[] {
  const k = 0.34 / (1 + (period + 1) / (252 - 1));
  const raw: number[] = [];
  for (let i = 1; i < bars.length; i++) {
    const b = bars[i], p = bars[i - 1];
    if (b.o <= 0 || p.c <= 0 || b.l <= 0 || b.c <= 0 || b.h <= 0) { raw.push(0); continue; }
    const on = Math.log(b.o / p.c) ** 2;
    const oc = Math.log(b.c / b.o) ** 2;
    const rs = Math.log(b.h / b.c) * Math.log(b.h / b.o) + Math.log(b.l / b.c) * Math.log(b.l / b.o);
    raw.push(on + k * oc + (1 - k) * rs);
  }
  const sm = smaRaw(raw, period);
  const out: Pt[] = [];
  bars.forEach((b, i) => { if (i > 0 && sm[i - 1] != null && sm[i - 1]! > 0) out.push({ time: b.t, value: r2(Math.sqrt(sm[i - 1]!) * Math.sqrt(252) * 100) }); });
  return out;
}
/** Donchian Width %: (upper-lower)/mid*100. */
export function donchianWidth(bars: Bar[], period = 20): Pt[] {
  const out: Pt[] = [];
  for (let i = period - 1; i < bars.length; i++) {
    const win = bars.slice(i - period + 1, i + 1);
    const up = Math.max(...win.map((b) => b.h)), dn = Math.min(...win.map((b) => b.l));
    const mid = (up + dn) / 2;
    out.push({ time: bars[i].t, value: r2(mid === 0 ? 0 : ((up - dn) / mid) * 100) });
  }
  return out;
}
/** Squeeze Pro: negative count while squeeze is on, positive off. */
export function squeezePro(bars: Bar[]): Pt[] {
  const s = ttmBase(bars);
  let count = 0;
  return s.map((p) => {
    if (p.value === 1) count++;
    else count = 0;
    return { time: p.time, value: count > 0 ? -count : 0 };
  });
}
/** Range Expansion Index (-100..100 simplified). */
export function rangeExpansion(bars: Bar[], period = 14): Pt[] {
  const out: Pt[] = [];
  for (let i = period; i < bars.length; i++) {
    const win = bars.slice(i - period + 1, i + 1);
    let num = 0, den = 0;
    win.forEach((b, j) => {
      const prev = j === 0 ? bars[i - period] : win[j - 1];
      if (!prev) return;
      num += Math.abs(b.h + b.l - prev.h - prev.l);
      den += Math.abs(b.h - b.l);
    });
    out.push({ time: bars[i].t, value: r2(den === 0 ? 0 : (num / den) * 100) });
  }
  return out;
}
/** Volatility Cone: HV 10/20/60 lines. */
export function hvCone(bars: Bar[]): Array<{ label: string; pts: Pt[] }> {
  return [10, 20, 60].map((p) => ({ label: `HV${p}`, pts: historicalVolatility(bars, p) }));
}

/* ── 6. Smart money / structure extras ── */

/** Liquidity sweeps: wick beyond last swing then close back inside. */
export function liquiditySweeps(bars: Bar[]): Array<{ time: number; price: number; kind: "top" | "bottom" }> {
  const fr = fractals(bars);
  const out: Array<{ time: number; price: number; kind: "top" | "bottom" }> = [];
  let lastHi: number | null = null, lastLo: number | null = null;
  let hiI = 0, loI = 0;
  bars.forEach((b, i) => {
    while (hiI < fr.up.length && fr.up[hiI].time <= b.t) lastHi = fr.up[hiI++].value;
    while (loI < fr.down.length && fr.down[loI].time <= b.t) lastLo = fr.down[loI++].value;
    if (i < 5) return;
    if (lastHi != null && b.h > lastHi && b.c < lastHi) out.push({ time: b.t, price: r2(b.h), kind: "top" });
    if (lastLo != null && b.l < lastLo && b.c > lastLo) out.push({ time: b.t, price: r2(b.l), kind: "bottom" });
  });
  return out;
}
/** Equal Highs / Equal Lows (swing points within 0.1%). */
export function equalHighLows(bars: Bar[]): { highs: Pt[]; lows: Pt[] } {
  const fr = fractals(bars);
  const near = (a: Pt[]): Pt[] => {
    const out: Pt[] = [];
    for (let i = 1; i < a.length; i++) {
      if (Math.abs(a[i].value - a[i - 1].value) <= a[i].value * 0.001) out.push(a[i]);
    }
    return out;
  };
  return { highs: near(fr.up), lows: near(fr.down) };
}
/** Fair Value Gaps: bullish zones [top of candle i-2, bottom of candle i]. */
export function fairValueGaps(bars: Bar[]): Array<{ t0: number; t1: number; lo: number; hi: number; bull: boolean }> {
  const out: Array<{ t0: number; t1: number; lo: number; hi: number; bull: boolean }> = [];
  for (let i = 2; i < bars.length; i++) {
    if (bars[i].l > bars[i - 2].h) out.push({ t0: bars[i - 2].t, t1: bars[i].t, lo: r2(bars[i - 2].h), hi: r2(bars[i].l), bull: true });
    else if (bars[i].h < bars[i - 2].l) out.push({ t0: bars[i - 2].t, t1: bars[i].t, lo: r2(bars[i].h), hi: r2(bars[i - 2].l), bull: false });
  }
  return out.slice(-60);
}
/** Order Blocks (simple): last opposite candle before a strong displacement. */
export function orderBlocks(bars: Bar[]): Array<{ t0: number; t1: number; lo: number; hi: number; bull: boolean }> {
  const a = atrRaw(bars, 14);
  const out: Array<{ t0: number; t1: number; lo: number; hi: number; bull: boolean }> = [];
  for (let i = 14; i < bars.length; i++) {
    const body = Math.abs(bars[i].c - bars[i].o);
    const av = a[i - 1] ?? 0;
    if (body < av * 1.2 || av === 0) continue;
    const bull = bars[i].c > bars[i].o;
    let j = i - 1;
    while (j >= i - 6 && j >= 0 && (bull ? bars[j].c >= bars[j].o : bars[j].c <= bars[j].o)) j--;
    if (j < 0 || j < i - 6) continue;
    out.push({ t0: bars[j].t, t1: bars[i].t, lo: r2(Math.min(bars[j].o, bars[j].c, bars[j].l)), hi: r2(Math.max(bars[j].o, bars[j].c, bars[j].h)), bull });
  }
  return out.slice(-40);
}
/** Premium/Discount levels from the last-250-bar range (for price lines). */
export function premiumDiscount(bars: Bar[]): Array<{ label: string; price: number }> {
  if (bars.length < 2) return [];
  const win = bars.slice(-250);
  const hi = Math.max(...win.map((b) => b.h)), lo = Math.min(...win.map((b) => b.l));
  return [
    { label: "100% Equilibrium top", price: r2(hi) },
    { label: "75% Premium", price: r2(lo + (hi - lo) * 0.75) },
    { label: "50% Equilibrium", price: r2(lo + (hi - lo) * 0.5) },
    { label: "25% Discount", price: r2(lo + (hi - lo) * 0.25) },
    { label: "0% Range low", price: r2(lo) },
  ];
}
/** Displacement candles: body >= 1.5*ATR. */
export function displacements(bars: Bar[]): Pt[] {
  const a = atrRaw(bars, 14);
  const out: Pt[] = [];
  bars.forEach((b, i) => {
    if (i < 1) return;
    const av = a[i - 1] ?? 0;
    if (av > 0 && Math.abs(b.c - b.o) >= av * 1.5) out.push({ time: b.t, value: r2(b.c) });
  });
  return out;
}
/** Supply/Demand zones (simple): base then strong impulse away. */
export function supplyDemandZones(bars: Bar[]): Array<{ from: number; to: number; lo: number; hi: number; demand: boolean }> {
  const a = atrRaw(bars, 14);
  const out: Array<{ from: number; to: number; lo: number; hi: number; demand: boolean }> = [];
  for (let i = 10; i < bars.length - 2; i++) {
    const base = bars.slice(i - 2, i + 1);
    const bHi = Math.max(...base.map((b) => b.h)), bLo = Math.min(...base.map((b) => b.l));
    const av = a[i - 1] ?? 0;
    if (av === 0 || bHi - bLo > av) continue;
    const nxt = bars[i + 1], nxt2 = bars[i + 2];
    if (!nxt || !nxt2) continue;
    const upImp = nxt.c > nxt.o && Math.abs(nxt.c - nxt.o) > av * 1.2 && nxt2.c > bHi;
    const dnImp = nxt.c < nxt.o && Math.abs(nxt.c - nxt.o) > av * 1.2 && nxt2.c < bLo;
    if (upImp) out.push({ from: bars[i - 2].t, to: nxt2.t, lo: r2(bLo), hi: r2(bHi), demand: true });
    else if (dnImp) out.push({ from: bars[i - 2].t, to: nxt2.t, lo: r2(bLo), hi: r2(bHi), demand: false });
  }
  return out.slice(-30);
}

/* ── 7. Statistics / quantitative ── */

/** Z-Score of close vs SMA(n). */
export function zScore(bars: Bar[], period = 20): Pt[] {
  const m = smaRaw(closes(bars), period);
  const sd = bars.map((_, i) => {
    const win = closes(bars).slice(Math.max(0, i - period + 1), i + 1);
    const mean = win.reduce((a, v) => a + v, 0) / win.length;
    return Math.sqrt(win.reduce((a, v) => a + (v - mean) ** 2, 0) / win.length);
  });
  const out: Pt[] = [];
  bars.forEach((b, i) => { if (m[i] != null && sd[i] > 0) out.push({ time: b.t, value: r2((b.c - m[i]!) / sd[i]) }); });
  return out;
}
/** Linear Regression Slope (% per bar). */
export function linRegSlope(bars: Bar[], period = 20): Pt[] {
  const vals = closes(bars);
  const out: Pt[] = [];
  for (let i = period - 1; i < bars.length; i++) {
    const lr = linRegAt(vals, i, period);
    out.push({ time: bars[i].t, value: r2((lr.slope / (vals[i] || 1)) * 100) });
  }
  return out;
}
/** Linear Regression R-Squared (0-100). */
export function linRegR2(bars: Bar[], period = 20): Pt[] {
  const vals = closes(bars);
  const out: Pt[] = [];
  for (let i = period - 1; i < bars.length; i++) out.push({ time: bars[i].t, value: r2(linRegAt(vals, i, period).r2 * 100) });
  return out;
}
/** Standard Error series (regression SE at last bar). */
export function stdError(bars: Bar[], period = 20): Pt[] {
  const vals = closes(bars);
  const out: Pt[] = [];
  for (let i = period - 1; i < bars.length; i++) out.push({ time: bars[i].t, value: r2(linRegAt(vals, i, period).se) });
  return out;
}
/** Percentile Rank of close within last 100 bars (0-100). */
export function percentileRank(bars: Bar[], period = 100): Pt[] {
  const out: Pt[] = [];
  for (let i = period - 1; i < bars.length; i++) {
    const win = closes(bars).slice(i - period + 1, i + 1);
    out.push({ time: bars[i].t, value: r2((win.filter((v) => v <= bars[i].c).length / win.length) * 100) });
  }
  return out;
}
/** Volume Percentile Rank within last 100 bars (0-100). */
export function volPercentileRank(bars: Bar[], period = 100): Pt[] {
  const out: Pt[] = [];
  for (let i = period - 1; i < bars.length; i++) {
    const win = bars.slice(i - period + 1, i + 1).map((b) => b.v);
    out.push({ time: bars[i].t, value: r2((win.filter((v) => v <= bars[i].v).length / win.length) * 100) });
  }
  return out;
}
function dailyReturns(bars: Bar[]): number[] {
  return bars.map((b, i) => (i === 0 || !bars[i - 1].c ? 0 : (b.c - bars[i - 1].c) / bars[i - 1].c));
}
/** Rolling Sharpe ratio (annualised, daily bars). */
export function rollingSharpe(bars: Bar[], period = 60): Pt[] {
  const rets = dailyReturns(bars);
  const out: Pt[] = [];
  for (let i = period - 1; i < bars.length; i++) {
    const win = rets.slice(i - period + 1, i + 1);
    const m = win.reduce((a, v) => a + v, 0) / win.length;
    const sd = Math.sqrt(win.reduce((a, v) => a + (v - m) ** 2, 0) / win.length);
    out.push({ time: bars[i].t, value: r2(sd === 0 ? 0 : (m / sd) * Math.sqrt(252)) });
  }
  return out;
}
/** Rolling Sortino ratio (annualised). */
export function rollingSortino(bars: Bar[], period = 60): Pt[] {
  const rets = dailyReturns(bars);
  const out: Pt[] = [];
  for (let i = period - 1; i < bars.length; i++) {
    const win = rets.slice(i - period + 1, i + 1);
    const m = win.reduce((a, v) => a + v, 0) / win.length;
    const dn = win.filter((v) => v < 0);
    const dsd = Math.sqrt(dn.reduce((a, v) => a + v * v, 0) / Math.max(1, win.length));
    out.push({ time: bars[i].t, value: r2(dsd === 0 ? 0 : (m / dsd) * Math.sqrt(252)) });
  }
  return out;
}
/** Rolling Calmar ratio (annualised return / max drawdown in window). */
export function rollingCalmar(bars: Bar[], period = 60): Pt[] {
  const out: Pt[] = [];
  for (let i = period - 1; i < bars.length; i++) {
    const win = bars.slice(i - period + 1, i + 1);
    let peak = -Infinity, maxDd = 0;
    for (const b of win) { peak = Math.max(peak, b.c); if (peak > 0) maxDd = Math.max(maxDd, (peak - b.c) / peak); }
    const ret = win[0].c ? (win[win.length - 1].c / win[0].c - 1) * (252 / period) : 0;
    out.push({ time: bars[i].t, value: r2(maxDd === 0 ? 0 : ret / maxDd) });
  }
  return out;
}
/** Hurst Exponent (simplified R/S over the window). */
export function hurstExponent(bars: Bar[], period = 100): Pt[] {
  const vals = closes(bars);
  const out: Pt[] = [];
  const rs = (win: number[]) => {
    const n = win.length;
    if (n < 4) return 1;
    const mean = win.reduce((a, v) => a + v, 0) / n;
    const devs = win.map((v) => v - mean);
    let cum = 0, mx = -Infinity, mn = Infinity;
    for (const d of devs) { cum += d; mx = Math.max(mx, cum); mn = Math.min(mn, cum); }
    const sd = Math.sqrt(win.reduce((a, v) => a + (v - mean) ** 2, 0) / n) || 1e-9;
    return (mx - mn) / sd;
  };
  for (let i = period - 1; i < bars.length; i++) {
    const win = vals.slice(i - period + 1, i + 1);
    const r1 = rs(win.slice(0, Math.floor(period / 2)));
    const r2v = rs(win.slice(Math.floor(period / 2)));
    const h = r1 > 0 && r2v > 0 ? Math.log((r1 + r2v) / 2) / Math.log(period / 2) : 0.5;
    out.push({ time: bars[i].t, value: r2(Math.max(0, Math.min(1, h))) });
  }
  return out;
}
/** Fractal Dimension Index: 2 - Hurst. */
export function fractalDimension(bars: Bar[], period = 100): Pt[] {
  return hurstExponent(bars, period).map((p) => ({ time: p.time, value: r2(2 - p.value) }));
}
/** Entropy Indicator: normalised Shannon entropy of returns (0-1). */
export function entropyIndicator(bars: Bar[], period = 50, bins = 10): Pt[] {
  const rets = dailyReturns(bars);
  const out: Pt[] = [];
  for (let i = period - 1; i < bars.length; i++) {
    const win = rets.slice(i - period + 1, i + 1);
    const mn = Math.min(...win), mx = Math.max(...win);
    const counts = new Array(bins).fill(0);
    for (const v of win) counts[Math.min(bins - 1, Math.floor(((v - mn) / (mx - mn || 1)) * bins))]++;
    let ent = 0;
    for (const c of counts) if (c > 0) { const p = c / win.length; ent -= p * Math.log2(p); }
    out.push({ time: bars[i].t, value: r2(ent / Math.log2(bins)) });
  }
  return out;
}
/** Autocorrelation of returns (lag 1, rolling). */
export function autocorrelation(bars: Bar[], period = 50): Pt[] {
  const rets = dailyReturns(bars);
  const out: Pt[] = [];
  for (let i = period - 1; i < bars.length; i++) {
    const win = rets.slice(i - period + 1, i + 1);
    const m = win.reduce((a, v) => a + v, 0) / win.length;
    let num = 0, den = 0;
    for (let j = 1; j < win.length; j++) num += (win[j] - m) * (win[j - 1] - m);
    for (const v of win) den += (v - m) ** 2;
    out.push({ time: bars[i].t, value: r2(den === 0 ? 0 : num / den) });
  }
  return out;
}
/** Kalman Filter smoothed price (random-walk model). */
export function kalmanFilter(bars: Bar[], q = 0.01, r = 0.5): Pt[] {
  const vals = closes(bars);
  const out: Pt[] = [];
  let x = vals[0] ?? 0;
  let p = 1;
  vals.forEach((v, i) => {
    if (i === 0) { out.push({ time: bars[i].t, value: r2(x) }); return; }
    p = p + q;
    const k = p / (p + r);
    x = x + k * (v - x);
    p = (1 - k) * p;
    out.push({ time: bars[i].t, value: r2(x) });
  });
  return out;
}
/** Gaussian Channel: EMA +/- mult * ATR. */
export function gaussianChannel(bars: Bar[], period = 14, mult = 2): { mid: Pt[]; upper: Pt[]; lower: Pt[] } {
  const e = emaRaw(closes(bars), period);
  const a = atrRaw(bars, period);
  const mid = toPts(bars, e);
  const upper: Pt[] = [], lower: Pt[] = [];
  bars.forEach((b, i) => { if (i >= 1) { const av = a[i - 1] ?? 0; upper.push({ time: b.t, value: r2(e[i] + mult * av) }); lower.push({ time: b.t, value: r2(e[i] - mult * av) }); } });
  return { mid, upper, lower };
}

/* Benchmark-based stats (need Compare bars; empty when none). */
function benchAligned(bars: Bar[], bench: Bar[]): Array<{ t: number; rc: number; rb: number }> {
  const bm = new Map(bench.map((b) => [b.t, b.c]));
  const out: Array<{ t: number; rc: number; rb: number }> = [];
  for (let i = 1; i < bars.length; i++) {
    const b0 = bm.get(bars[i - 1].t), b1 = bm.get(bars[i].t);
    if (b0 && b1 && bars[i - 1].c) out.push({ t: bars[i].t, rc: (bars[i].c - bars[i - 1].c) / bars[i - 1].c, rb: (b1 - b0) / b0 });
  }
  return out;
}
function rollingBetaAlpha(al: Array<{ t: number; rc: number; rb: number }>, period: number) {
  const beta: Pt[] = [], alpha: Pt[] = [], corr: Pt[] = [], cov: Pt[] = [];
  for (let i = period - 1; i < al.length; i++) {
    const win = al.slice(i - period + 1, i + 1);
    const mb = win.reduce((a, x) => a + x.rb, 0) / period;
    const mc = win.reduce((a, x) => a + x.rc, 0) / period;
    let vb = 0, vc = 0, cv = 0;
    for (const x of win) { vb += (x.rb - mb) ** 2; vc += (x.rc - mc) ** 2; cv += (x.rc - mc) * (x.rb - mb); }
    const b = vb === 0 ? 0 : cv / vb;
    beta.push({ time: win[win.length - 1].t, value: r2(b) });
    alpha.push({ time: win[win.length - 1].t, value: r2((mc - b * mb) * 100) });
    corr.push({ time: win[win.length - 1].t, value: r2(vb === 0 || vc === 0 ? 0 : cv / Math.sqrt(vb * vc)) });
    cov.push({ time: win[win.length - 1].t, value: r2(cv / period) });
  }
  return { beta, alpha, corr, cov };
}
/** Beta vs benchmark (rolling 60, needs Compare bars). */
export function betaCoeff(bars: Bar[], bench: Bar[], period = 60): Pt[] {
  if (!bench.length) return [];
  return rollingBetaAlpha(benchAligned(bars, bench), period).beta;
}
/** Alpha vs benchmark (%/day, rolling 60). */
export function alphaCoeff(bars: Bar[], bench: Bar[], period = 60): Pt[] {
  if (!bench.length) return [];
  return rollingBetaAlpha(benchAligned(bars, bench), period).alpha;
}
/** Correlation Coefficient vs benchmark (rolling 60). */
export function correlationCoeff(bars: Bar[], bench: Bar[], period = 60): Pt[] {
  if (!bench.length) return [];
  return rollingBetaAlpha(benchAligned(bars, bench), period).corr;
}
/** Covariance vs benchmark (rolling 60). */
export function covarianceCoeff(bars: Bar[], bench: Bar[], period = 60): Pt[] {
  if (!bench.length) return [];
  return rollingBetaAlpha(benchAligned(bars, bench), period).cov;
}
/** Relative performance vs benchmark (%) over the common range. */
export function relPerformance(bars: Bar[], bench: Bar[]): Pt[] {
  if (!bench.length || !bars.length) return [];
  const bm = new Map(bench.map((b) => [b.t, b.c]));
  const common = bars.filter((b) => bm.has(b.t));
  if (common.length < 2) return [];
  const c0 = common[0].c, b0 = bm.get(common[0].t)!;
  return common.map((b) => ({ time: b.t, value: r2((((b.c / c0) / (bm.get(b.t)! / b0)) - 1) * 100) }));
}

/* ── 8. Pattern detectors (zigzag-swing based, heuristics) ── */

type Swing = { time: number; price: number; high: boolean };
function swings(bars: Bar[]): Swing[] {
  const zz = zigzag(bars, 5);
  const out: Swing[] = [];
  for (let i = 1; i < zz.length - 1; i++) {
    const prev = zz[i - 1], cur = zz[i], next = zz[i + 1];
    const isHigh = cur.value > prev.value && cur.value >= next.value;
    const isLow = cur.value < prev.value && cur.value <= next.value;
    if (isHigh || isLow) out.push({ time: cur.time, price: cur.value, high: isHigh });
  }
  return out;
}
function nearEqual(a: number, b: number, pct = 0.01) { return Math.abs(a - b) <= Math.max(a, b) * pct; }

/** Double Top / Double Bottom markers. */
export function doubleTopBottom(bars: Bar[]): Array<{ time: number; price: number; label: string }> {
  const sw = swings(bars);
  const out: Array<{ time: number; price: number; label: string }> = [];
  for (let i = 2; i < sw.length; i++) {
    const a = sw[i - 2], b = sw[i - 1], c = sw[i];
    if (a.high && c.high && nearEqual(a.price, c.price) && !b.high) out.push({ time: c.time, price: c.price, label: "Double Top" });
    if (!a.high && !c.high && nearEqual(a.price, c.price) && b.high) out.push({ time: c.time, price: c.price, label: "Double Bottom" });
  }
  return out;
}
/** Triple Top / Triple Bottom markers. */
export function tripleTopBottom(bars: Bar[]): Array<{ time: number; price: number; label: string }> {
  const sw = swings(bars).filter((s, i, arr) => i === 0 || s.high !== arr[i - 1].high);
  const out: Array<{ time: number; price: number; label: string }> = [];
  const highs = sw.filter((s) => s.high), lows = sw.filter((s) => !s.high);
  for (let i = 2; i < highs.length; i++) if (highs.slice(i - 2, i + 1).every((s) => nearEqual(s.price, highs[i].price))) out.push({ time: highs[i].time, price: highs[i].price, label: "Triple Top" });
  for (let i = 2; i < lows.length; i++) if (lows.slice(i - 2, i + 1).every((s) => nearEqual(s.price, lows[i].price))) out.push({ time: lows[i].time, price: lows[i].price, label: "Triple Bottom" });
  return out;
}
/** Head & Shoulders / Inverse markers. */
export function headShoulders(bars: Bar[]): Array<{ time: number; price: number; label: string }> {
  const sw = swings(bars);
  const out: Array<{ time: number; price: number; label: string }> = [];
  for (let i = 2; i < sw.length - 2; i++) {
    const l = sw[i - 2], lt = sw[i - 1], head = sw[i], rt = sw[i + 1], r = sw[i + 2];
    if (l.high && head.high && r.high && head.price > l.price && head.price > r.price && nearEqual(l.price, r.price, 0.03) && !lt.high && !rt.high && nearEqual(lt.price, rt.price, 0.03)) {
      out.push({ time: head.time, price: head.price, label: "Head & Shoulders" });
    }
    if (!l.high && !head.high && !r.high && head.price < l.price && head.price < r.price && nearEqual(l.price, r.price, 0.03) && lt.high && rt.high && nearEqual(lt.price, rt.price, 0.03)) {
      out.push({ time: head.time, price: head.price, label: "Inverse H&S" });
    }
  }
  return out;
}
/** Cup & Handle marker (heuristic on last swing structure). */
export function cupHandle(bars: Bar[]): Array<{ time: number; price: number; label: string }> {
  const sw = swings(bars);
  const out: Array<{ time: number; price: number; label: string }> = [];
  for (let i = 3; i < sw.length; i++) {
    const a = sw[i - 3], b = sw[i - 2], c = sw[i - 1], d = sw[i];
    if (a.high && !b.high && c.high && nearEqual(a.price, c.price, 0.03) && b.price < a.price * 0.92 && d.high && d.price <= c.price && d.price > b.price) {
      out.push({ time: d.time, price: d.price, label: "Cup & Handle" });
    }
  }
  return out;
}
/** Flag & Pennant marker: impulse then tight sideways base. */
export function flagPennant(bars: Bar[]): Array<{ time: number; price: number; label: string }> {
  const out: Array<{ time: number; price: number; label: string }> = [];
  for (let i = 20; i < bars.length; i++) {
    const imp = bars.slice(i - 10, i - 5);
    const base = bars.slice(i - 5, i + 1);
    const impMove = Math.abs(imp[imp.length - 1].c - imp[0].c);
    const baseRange = Math.max(...base.map((b) => b.h)) - Math.min(...base.map((b) => b.l));
    if (impMove > 0 && baseRange < impMove * 0.35 && baseRange > 0) out.push({ time: bars[i].t, price: r2(bars[i].c), label: impMove > 0 && bars[i - 5].c > imp[0].c ? "Flag/Pennant" : "Flag/Pennant" });
  }
  return out.slice(-20);
}
/** Wedge & Triangle marker from converging swing slopes. */
export function wedgeTriangle(bars: Bar[]): Array<{ time: number; price: number; label: string }> {
  const sw = swings(bars);
  const out: Array<{ time: number; price: number; label: string }> = [];
  const highs = sw.filter((s) => s.high), lows = sw.filter((s) => !s.high);
  for (let i = 2; i < highs.length && i < lows.length; i++) {
    const [h0, h1, h2] = [highs[i - 2], highs[i - 1], highs[i]];
    const [l0, l1, l2] = [lows[i - 2], lows[i - 1], lows[i]];
    const hDown = h2.price < h1.price && h1.price < h0.price;
    const lUp = l2.price > l1.price && l1.price > l0.price;
    if (hDown && lUp) out.push({ time: h2.time, price: h2.price, label: "Triangle" });
    else if (hDown && !lUp && l2.price <= l1.price) out.push({ time: h2.time, price: h2.price, label: "Wedge" });
    else if (!hDown && lUp && h2.price >= h1.price) out.push({ time: h2.time, price: h2.price, label: "Wedge" });
  }
  return out;
}

/* ── 10. Nepal bars-based extras ── */

/** Turnover Momentum: % change of SMA(close*volume, 20) over 12 bars. */
export function turnoverMomentum(bars: Bar[]): Pt[] {
  const tv = smaRaw(bars.map((b) => b.c * b.v), 20);
  const out: Pt[] = [];
  bars.forEach((b, i) => { if (i >= 12 && tv[i] != null && tv[i - 12]) out.push({ time: b.t, value: r2(((tv[i]! - tv[i - 12]!) / tv[i - 12]!) * 100) }); });
  return out;
}
/** Liquidity Strength Score: percentile rank of SMA(volume,20) (0-100). */
export function liquidityScore(bars: Bar[]): Pt[] {
  const vma = smaRaw(bars.map((b) => b.v), 20);
  const out: Pt[] = [];
  bars.forEach((b, i) => {
    if (vma[i] == null) return;
    const win = vma.slice(Math.max(0, i - 99), i + 1).filter((v): v is number => v != null);
    out.push({ time: b.t, value: r2((win.filter((v) => v <= vma[i]!).length / win.length) * 100) });
  });
  return out;
}
/** Consecutive bullish(+)/bearish(-) days count. */
export function consecutiveDays(bars: Bar[]): Pt[] {
  let n = 0;
  return bars.map((b, i) => {
    if (i === 0) return { time: b.t, value: 0 };
    n = b.c > bars[i - 1].c ? (n > 0 ? n + 1 : 1) : b.c < bars[i - 1].c ? (n < 0 ? n - 1 : -1) : 0;
    return { time: b.t, value: n };
  });
}
