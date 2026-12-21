/**
 * Remaining indicators from the NEPSE list. Pure functions computed from the
 * bars the chart already loaded. Uses public exports of indicators.ts plus
 * small private helpers kept here so the original file stays untouched.
 */
import {
  accumulationDistribution, adx, bollinger, fractals, keltner, vwap,
  type Bar, type Pt,
} from "./indicators";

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

function nptDay(t: number): string {
  return new Date((t + 20700) * 1000).toISOString().slice(0, 10);
}

/** Volume Weighted Moving Average: sum(c*v)/sum(v) over the window. */
export function vwma(bars: Bar[], period: number): Pt[] {
  if (!bars.some((b) => b.v > 0)) return [];
  const out: Pt[] = [];
  for (let i = period - 1; i < bars.length; i++) {
    let pv = 0, vol = 0;
    for (let j = i - period + 1; j <= i; j++) { pv += bars[j].c * bars[j].v; vol += bars[j].v; }
    if (vol > 0) out.push({ time: bars[i].t, value: r2(pv / vol) });
  }
  return out;
}

/** Directional Movement Index (+DI/-DI smoothed lines, ADX as DX). */
export function dmi(bars: Bar[], period = 14): { plus: Pt[]; minus: Pt[]; dx: Pt[] } {
  const d = adx(bars, period);
  return { plus: d.plusDi, minus: d.minusDi, dx: d.adx };
}

/** Bill Williams Alligator: SMMA(13,8) jaw / SMMA(8,5) teeth / SMMA(5,3) lips on median price. */
export function alligator(bars: Bar[]): { jaw: Pt[]; teeth: Pt[]; lips: Pt[] } {
  const smma = (vals: number[], period: number): number[] => {
    const out: number[] = [];
    let s = 0;
    for (let i = 0; i < vals.length; i++) {
      if (i < period) s += vals[i] / period;
      else s = (s * (period - 1) + vals[i]) / period;
      out.push(s);
    }
    return out;
  };
  const med = bars.map((b) => (b.h + b.l) / 2);
  const mk = (period: number, off: number): Pt[] => {
    const v = smma(med, period);
    const out: Pt[] = [];
    for (let i = off; i < bars.length; i++) out.push({ time: bars[i].t, value: r2(v[i - off]) });
    return out;
  };
  return { jaw: mk(13, 8), teeth: mk(8, 5), lips: mk(5, 3) };
}

/** Classic Momentum: close now minus close n bars ago. */
export function momentum(bars: Bar[], period = 12): Pt[] {
  const out: Pt[] = [];
  for (let i = period; i < bars.length; i++) out.push({ time: bars[i].t, value: r2(bars[i].c - bars[i - period].c) });
  return out;
}

/** Chaikin Oscillator: EMA(fast) - EMA(slow) of Accumulation/Distribution. */
export function chaikinOscillator(bars: Bar[], fast = 3, slow = 10): Pt[] {
  const ad = accumulationDistribution(bars).map((p) => p.value);
  const f = emaRaw(ad, fast);
  const s = emaRaw(ad, slow);
  return bars.map((b, i) => ({ time: b.t, value: r2(f[i] - s[i]) }));
}

/** Relative Volume: bar volume / average volume over the window. */
export function rvol(bars: Bar[], period = 20): Pt[] {
  const out: Pt[] = [];
  for (let i = period - 1; i < bars.length; i++) {
    let s = 0;
    for (let j = i - period + 1; j <= i; j++) s += bars[j].v;
    const avg = s / period;
    if (avg > 0) out.push({ time: bars[i].t, value: r2(bars[i].v / avg) });
  }
  return out;
}

/** Volume Profile over the visible bars (price-bin volume, POC flagged). */
export function volumeProfile(bars: Bar[], bins = 24): Array<{ lo: number; hi: number; vol: number; poc: boolean }> {
  if (!bars.length) return [];
  const hi = Math.max(...bars.map((b) => b.h));
  const lo = Math.min(...bars.map((b) => b.l));
  if (!(hi > lo)) return [];
  const w = (hi - lo) / bins;
  const rows = Array.from({ length: bins }, (_, i) => ({ lo: r2(lo + i * w), hi: r2(lo + (i + 1) * w), vol: 0, poc: false }));
  for (const b of bars) {
    const idx = Math.min(bins - 1, Math.max(0, Math.floor(((b.h + b.l + b.c) / 3 - lo) / w)));
    rows[idx].vol += b.v;
  }
  let max = 0;
  for (const r of rows) if (r.vol > max) max = r.vol;
  for (const r of rows) r.poc = r.vol === max && max > 0;
  return rows;
}

/** Chandelier Exit: HH - mult*ATR (long) / LL + mult*ATR (short). */
export function chandelierExit(bars: Bar[], period = 22, mult = 3): { long: Pt[]; short: Pt[] } {
  const long: Pt[] = [], short: Pt[] = [];
  const a = atrRaw(bars, period);
  for (let i = Math.max(period, 1); i < bars.length; i++) {
    const win = bars.slice(i - period + 1, i + 1);
    const av = a[i - 1] ?? 0;
    long.push({ time: bars[i].t, value: r2(Math.max(...win.map((b) => b.h)) - mult * av) });
    short.push({ time: bars[i].t, value: r2(Math.min(...win.map((b) => b.l)) + mult * av) });
  }
  return { long, short };
}

/** Bollinger BandWidth %: (upper-lower)/mid*100. */
export function bbWidth(bars: Bar[], period = 20, mult = 2): Pt[] {
  const b = bollinger(bars, period, mult);
  const mid = new Map(b.basis.map((p) => [p.time, p.value]));
  return b.upper.map((p, i) => {
    const m = mid.get(p.time) ?? 0;
    return { time: p.time, value: r2(m === 0 ? 0 : ((p.value - b.lower[i].value) / m) * 100) };
  });
}

function prevPeriodLevels(bars: Bar[], keyOf: (t: number) => string): Array<{ pdh: number; pdl: number } | null> {
  const byKey = new Map<string, { h: number; l: number }>();
  const order: string[] = [];
  for (const b of bars) {
    const k = keyOf(b.t);
    const cur = byKey.get(k);
    if (!cur) { byKey.set(k, { h: b.h, l: b.l }); order.push(k); }
    else { cur.h = Math.max(cur.h, b.h); cur.l = Math.min(cur.l, b.l); }
  }
  const keyIdx = new Map(order.map((k, i) => [k, i]));
  return bars.map((b) => {
    const ki = keyIdx.get(keyOf(b.t)) ?? 0;
    const prev = ki > 0 ? byKey.get(order[ki - 1]) : undefined;
    return prev ? { pdh: r2(prev.h), pdl: r2(prev.l) } : null;
  });
}

/** Previous-day high/low step lines (from loaded bars). */
export function prevDayLevels(bars: Bar[]): Array<{ time: number; pdh: number; pdl: number } | null> {
  const lv = prevPeriodLevels(bars, (t) => nptDay(t));
  return bars.map((b, i) => (lv[i] ? { time: b.t, pdh: lv[i]!.pdh, pdl: lv[i]!.pdl } : null));
}

/** Previous-week high/low step lines (week starts Monday NPT). */
export function prevWeekLevels(bars: Bar[]): Array<{ time: number; pdh: number; pdl: number } | null> {
  const weekKey = (t: number) => {
    const d = new Date((t + 20700) * 1000);
    const monday = new Date(d);
    monday.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
    return monday.toISOString().slice(0, 10);
  };
  const lv = prevPeriodLevels(bars, weekKey);
  return bars.map((b, i) => (lv[i] ? { time: b.t, pdh: lv[i]!.pdh, pdl: lv[i]!.pdl } : null));
}

/** Camarilla pivots from the last bar (classic 1.1 range factors). */
export function camarillaLevels(bars: Bar[]) {
  const last = bars[bars.length - 1];
  if (!last) return null;
  const p = (last.h + last.l + last.c) / 3;
  const range = last.h - last.l;
  return {
    p: r2(p),
    r3: r2(p + (range * 1.1) / 2),
    r2: r2(p + (range * 1.1) / 4),
    r1: r2(p + (range * 1.1) / 12),
    s1: r2(p - (range * 1.1) / 12),
    s2: r2(p - (range * 1.1) / 4),
    s3: r2(p - (range * 1.1) / 2),
  };
}

/** CPR (Central Pivot Range): TC/BC around the pivot from the last bar. */
export function cprLevels(bars: Bar[]) {
  const last = bars[bars.length - 1];
  if (!last) return null;
  const p = (last.h + last.l + last.c) / 3;
  const tc = (p + last.h) / 2;
  const bc = (p + last.l) / 2;
  return { p: r2(p), tc: r2(Math.max(tc, p)), bc: r2(Math.min(bc, p)), width: r2(Math.abs(tc - bc)) };
}

/** VWAP deviation bands: VWAP +/- mult * stdev(typical price that session). */
export function vwapBands(bars: Bar[], mult = 1): { vwap: Pt[]; upper: Pt[]; lower: Pt[] } {
  const base = vwap(bars);
  const upper: Pt[] = [], lower: Pt[] = [];
  if (!bars.some((b) => b.v > 0)) return { vwap: base, upper, lower };
  let pv = 0, vol = 0;
  const tps: number[] = [];
  let curDay = "";
  for (const b of bars) {
    const day = nptDay(b.t);
    if (day !== curDay) { pv = 0; vol = 0; tps.length = 0; curDay = day; }
    const tp = (b.h + b.l + b.c) / 3;
    tps.push(tp);
    pv += tp * b.v; vol += b.v;
    const v = vol > 0 ? pv / vol : b.c;
    const mean = tps.reduce((a, x) => a + x, 0) / tps.length;
    const sd = Math.sqrt(tps.reduce((a, x) => a + (x - mean) ** 2, 0) / tps.length);
    upper.push({ time: b.t, value: r2(v + mult * sd) });
    lower.push({ time: b.t, value: r2(v - mult * sd) });
  }
  return { vwap: base, upper, lower };
}

/** Anchored VWAP from the first loaded bar (no session reset). */
export function anchoredVwap(bars: Bar[]): Pt[] {
  if (!bars.some((b) => b.v > 0)) return [];
  let pv = 0, vol = 0;
  return bars.map((b) => {
    const tp = (b.h + b.l + b.c) / 3;
    pv += tp * b.v; vol += b.v;
    return { time: b.t, value: r2(vol > 0 ? pv / vol : b.c) };
  });
}

/** Linear regression channel (LSQ mid line at bar i, +/- mult*stdev bands). */
export function linRegChannel(bars: Bar[], period = 20, mult = 2): { mid: Pt[]; upper: Pt[]; lower: Pt[] } {
  const mid: Pt[] = [], upper: Pt[] = [], lower: Pt[] = [];
  for (let i = period - 1; i < bars.length; i++) {
    const win = bars.slice(i - period + 1, i + 1);
    const n = period;
    const sx = (n * (n - 1)) / 2;
    const sy = win.reduce((a, b) => a + b.c, 0);
    let sxx = 0, sxy = 0;
    win.forEach((b, j) => { sxx += j * j; sxy += j * b.c; });
    const denom = n * sxx - sx * sx;
    const slope = denom === 0 ? 0 : (n * sxy - sx * sy) / denom;
    const intercept = (sy - slope * sx) / n;
    const est = intercept + slope * (n - 1);
    const sd = Math.sqrt(win.reduce((a, b, j) => a + (b.c - (intercept + slope * j)) ** 2, 0) / n);
    mid.push({ time: bars[i].t, value: r2(est) });
    upper.push({ time: bars[i].t, value: r2(est + mult * sd) });
    lower.push({ time: bars[i].t, value: r2(est - mult * sd) });
  }
  return { mid, upper, lower };
}

/** McGinley Dynamic (volatility-following smoothed average). */
export function mcgInley(bars: Bar[], period = 12): Pt[] {
  const out: Pt[] = [];
  let md = bars.length ? bars[0].c : 0;
  bars.forEach((b, i) => {
    if (i === 0) { out.push({ time: b.t, value: r2(md) }); return; }
    const ratio = Math.pow(b.c / (md || b.c || 1), 4);
    md = md + (b.c - md) / (period * ratio);
    out.push({ time: b.t, value: r2(md) });
  });
  return out;
}

/** Volatility Stop (ATR-based trailing stop lines, long/short). */
export function volatilityStop(bars: Bar[], period = 14, mult = 3): { long: Pt[]; short: Pt[] } {
  const a = atrRaw(bars, period);
  const long: Pt[] = [], short: Pt[] = [];
  for (let i = period; i < bars.length; i++) {
    const win = bars.slice(i - period + 1, i + 1);
    const av = a[i - 1] ?? 0;
    long.push({ time: bars[i].t, value: r2(Math.max(...win.map((b) => b.h)) - mult * av) });
    short.push({ time: bars[i].t, value: r2(Math.min(...win.map((b) => b.l)) + mult * av) });
  }
  return { long, short };
}

/** TTM Squeeze state: 1 when Bollinger Bands sit inside Keltner, else 0. */
export function ttmSqueeze(bars: Bar[], bbLen = 20, kcLen = 20, bbMult = 2, kcMult = 1.5): Pt[] {
  const bb = bollinger(bars, bbLen, bbMult);
  const kc = keltner(bars, kcLen, kcMult);
  const kcMap = new Map(kc.upper.map((p, i) => [p.time, { u: p.value, l: kc.lower[i]?.value ?? p.value }]));
  return bb.upper.map((p, i) => {
    const k = kcMap.get(p.time);
    const on = k ? p.value < k.u && bb.lower[i].value > k.l : false;
    return { time: p.time, value: on ? 1 : 0 };
  });
}

/** Market Structure labels (HH/HL/LH/LL) from fractal swing points. */
export function marketStructure(bars: Bar[]): Array<{ time: number; price: number; label: string }> {
  const fr = fractals(bars);
  const pts = [
    ...fr.up.map((p) => ({ ...p, kind: "H" as const })),
    ...fr.down.map((p) => ({ ...p, kind: "L" as const })),
  ].sort((a, b) => a.time - b.time);
  const out: Array<{ time: number; price: number; label: string }> = [];
  let prevH: number | null = null;
  let prevL: number | null = null;
  for (const p of pts) {
    if (p.kind === "H") {
      out.push({ time: p.time, price: p.value, label: prevH == null || p.value > prevH ? "HH" : "LH" });
      prevH = p.value;
    } else {
      out.push({ time: p.time, price: p.value, label: prevL == null || p.value < prevL ? "LL" : "HL" });
      prevL = p.value;
    }
  }
  return out;
}

/** BOS / CHoCH events: close breaking the last confirmed swing high/low. */
export function structureBreaks(bars: Bar[]): Array<{ time: number; price: number; kind: "BOS" | "CHoCH" }> {
  const ms = marketStructure(bars);
  const out: Array<{ time: number; price: number; kind: "BOS" | "CHoCH" }> = [];
  let lastH: number | null = null;
  let lastL: number | null = null;
  let upTrend = true;
  let mi = 0;
  for (const b of bars) {
    while (mi < ms.length && ms[mi].time < b.t) {
      const m = ms[mi++];
      if (m.label === "HH" || m.label === "LH") lastH = m.price;
      else lastL = m.price;
    }
    if (lastH != null && b.c > lastH) { out.push({ time: b.t, price: b.c, kind: upTrend ? "BOS" : "CHoCH" }); upTrend = true; lastH = null; }
    else if (lastL != null && b.c < lastL) { out.push({ time: b.t, price: b.c, kind: !upTrend ? "BOS" : "CHoCH" }); upTrend = false; lastL = null; }
  }
  return out;
}

/** Rule-based candlestick pattern names for one real bar. */
export function candlePattern(b: Bar, prev?: Bar): string[] {
  const names: string[] = [];
  const body = Math.abs(b.c - b.o);
  const range = b.h - b.l;
  const up = b.c >= b.o;
  if (range <= 0) return names;
  const upWick = b.h - Math.max(b.o, b.c);
  const lowWick = Math.min(b.o, b.c) - b.l;
  if (body <= range * 0.1 && upWick > range * 0.35 && lowWick > range * 0.35) names.push("Doji");
  if (lowWick > body * 2 && upWick < body * 0.5) names.push(up ? "Hammer" : "Hanging Man");
  if (upWick > body * 2 && lowWick < body * 0.5) names.push(up ? "Shooting Star" : "Inverted Hammer");
  if (prev) {
    const prevUp = prev.c >= prev.o;
    if (!prevUp && up && b.o < prev.c && b.c > prev.o && Math.abs(prev.c - prev.o) > body) names.push("Bullish Engulfing");
    if (prevUp && !up && b.o > prev.c && b.c < prev.o && Math.abs(prev.c - prev.o) > body) names.push("Bearish Engulfing");
    if (prevUp && up && b.c > prev.o) names.push("Marubozu");
  }
  return names;
}

/** All candlestick pattern hits over the loaded bars. */
export function candlePatterns(bars: Bar[]): Array<{ time: number; price: number; name: string }> {
  const out: Array<{ time: number; price: number; name: string }> = [];
  bars.forEach((b, i) => {
    for (const name of candlePattern(b, i > 0 ? bars[i - 1] : undefined)) {
      out.push({ time: b.t, price: r2(b.c), name });
    }
  });
  return out;
}
