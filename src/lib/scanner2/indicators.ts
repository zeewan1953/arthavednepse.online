// Pure indicator functions for ARTHAVED NEPSE v2 scanner. No I/O.

import type { Bar, IndicatorSnapshot } from "./types";

function sma(values: number[], n: number): number {
  if (values.length < n) return NaN;
  const slice = values.slice(-n);
  return slice.reduce((a, b) => a + b, 0) / slice.length;
}

function emaSeries(values: number[], period: number): number[] {
  const out: number[] = new Array(values.length).fill(NaN);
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

function atrSeries(bars: Bar[], period: number): number[] {
  const tr: number[] = [];
  for (let i = 0; i < bars.length; i++) {
    if (i === 0) tr.push(bars[i].h - bars[i].l);
    else {
      const hl = bars[i].h - bars[i].l;
      const hc = Math.abs(bars[i].h - bars[i - 1].c);
      const lc = Math.abs(bars[i].l - bars[i - 1].c);
      tr.push(Math.max(hl, hc, lc));
    }
  }
  // SMA of TR (simple ATR)
  const out: number[] = new Array(bars.length).fill(NaN);
  for (let i = period - 1; i < bars.length; i++) {
    const slice = tr.slice(i - period + 1, i + 1);
    out[i] = slice.reduce((a, b) => a + b, 0) / slice.length;
  }
  return out;
}

function rsiSeries(closes: number[], period: number): number[] {
  const out: number[] = new Array(closes.length).fill(NaN);
  if (closes.length < period + 1) return out;
  let gain = 0, loss = 0;
  for (let i = 1; i <= period; i++) {
    const d = closes[i] - closes[i - 1];
    if (d > 0) gain += d; else loss += -d;
  }
  let avgGain = gain / period;
  let avgLoss = loss / period;
  out[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  for (let i = period + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    const g = d > 0 ? d : 0;
    const l = d < 0 ? -d : 0;
    avgGain = (avgGain * (period - 1) + g) / period;
    avgLoss = (avgLoss * (period - 1) + l) / period;
    out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}

function pctReturn(bars: Bar[], n: number): number {
  if (bars.length < n + 1) return 0;
  const a = bars[bars.length - 1 - n].c;
  const b = bars[bars.length - 1].c;
  return a > 0 ? ((b - a) / a) * 100 : 0;
}

function maxHigh(bars: Bar[], n: number): number {
  const slice = bars.slice(-n);
  return slice.length ? Math.max(...slice.map((b) => b.h)) : NaN;
}
function minLow(bars: Bar[], n: number): number {
  const slice = bars.slice(-n);
  return slice.length ? Math.min(...slice.map((b) => b.l)) : NaN;
}

function bbBandwidthPercentile(closes: number[], lookback = 120): number {
  // bandwidth = (upper-lower)/middle using 20-period BB; percentile over lookback.
  const period = 20;
  const mult = 2;
  const bws: number[] = [];
  for (let i = period - 1; i < closes.length; i++) {
    const slice = closes.slice(i - period + 1, i + 1);
    const mean = slice.reduce((a, b) => a + b, 0) / period;
    const sd = Math.sqrt(slice.reduce((a, b) => a + (b - mean) ** 2, 0) / period);
    const upper = mean + mult * sd;
    const lower = mean - mult * sd;
    const bw = mean > 0 ? (upper - lower) / mean : 0;
    bws.push(bw);
  }
  if (bws.length === 0) return 50;
  const last = bws[bws.length - 1];
  const sorted = [...bws].sort((a, b) => a - b);
  const rank = sorted.filter((x) => x <= last).length;
  return (rank / sorted.length) * 100;
}

export function computeIndicators(bars: Bar[], indexBars: Bar[]): IndicatorSnapshot {
  const closes = bars.map((b) => b.c);
  const volumes = bars.map((b) => b.v);
  const ema10s = emaSeries(closes, 10);
  const ema21s = emaSeries(closes, 21);
  const atrs = atrSeries(bars, 14);
  const rsis = rsiSeries(closes, 14);

  const ema10 = ema10s[ema10s.length - 1];
  const ema21 = ema21s[ema21s.length - 1];
  const sma50 = sma(closes, 50);
  const sma200 = sma(closes, 200);
  const atr14 = atrs[atrs.length - 1];
  const rsi14 = rsis[rsis.length - 1];

  const sma50prev10 = bars.length >= 60 ? sma(closes.slice(0, -10), 50) : sma50;
  const sma200prev20 = bars.length >= 220 ? sma(closes.slice(0, -20), 200) : sma200;

  const volSma20 = sma(volumes, 20);
  const volRatio = volSma20 > 0 ? bars[bars.length - 1].v / volSma20 : 0;

  // 5-day up/down volume ratio
  let upVol = 0, downVol = 0;
  for (let i = Math.max(1, bars.length - 5); i < bars.length; i++) {
    if (bars[i].c >= bars[i - 1].c) upVol += bars[i].v; else downVol += bars[i].v;
  }
  const upDownVolRatio5 = downVol > 0 ? upVol / downVol : upVol > 0 ? 99 : 1;

  const high20 = maxHigh(bars, 20);
  const high55 = maxHigh(bars, 55);
  const high252 = maxHigh(bars, 252);
  const low20 = minLow(bars, 20);
  const low55 = minLow(bars, 55);
  const low252 = minLow(bars, 252);

  const last = bars[bars.length - 1];
  const distFrom52wHighPct = high252 > 0 ? ((high252 - last.c) / high252) * 100 : 0;

  // RS vs index
  const stockR20 = pctReturn(bars, 20);
  const stockR60 = pctReturn(bars, 60);
  const stockR120 = pctReturn(bars, 120);
  const idxR20 = pctReturn(indexBars, 20);
  const idxR60 = pctReturn(indexBars, 60);
  const idxR120 = pctReturn(indexBars, 120);
  const rs20 = stockR20 - idxR20;
  const rs60 = stockR60 - idxR60;
  const rs120 = stockR120 - idxR120;

  // RS line new 60-day high: stock/index ratio
  let rsLineNewHigh60 = false;
  if (indexBars.length >= 60 && bars.length >= 60) {
    const ratios: number[] = [];
    const n = Math.min(bars.length, indexBars.length);
    for (let i = 0; i < n; i++) {
      const ib = indexBars[indexBars.length - n + i];
      if (ib.c > 0) ratios.push(bars[bars.length - n + i].c / ib.c);
    }
    if (ratios.length >= 60) {
      const lastR = ratios[ratios.length - 1];
      const priorMax = Math.max(...ratios.slice(-61, -1));
      rsLineNewHigh60 = lastR >= priorMax;
    }
  }

  // Volatility contraction
  const atr10 = (() => {
    const a = atrSeries(bars, 10);
    return a[a.length - 1];
  })();
  const atr50 = (() => {
    const a = atrSeries(bars, 50);
    return a[a.length - 1];
  })();
  const atrRatio10_50 = atr50 > 0 ? atr10 / atr50 : 1;

  const range7 = bars.slice(-7).reduce((s, b) => s + (b.h - b.l), 0) / Math.max(1, Math.min(7, bars.length));
  const range20 = bars.slice(-20).reduce((s, b) => s + (b.h - b.l), 0) / Math.max(1, Math.min(20, bars.length));
  const range7vs20 = range20 > 0 ? range7 / range20 : 1;

  const bbBandwidthPct = bbBandwidthPercentile(closes, 120);

  // Base metrics: find consolidation near recent highs
  const lookback = Math.min(60, bars.length);
  const recent = bars.slice(-lookback);
  const baseHigh = Math.max(...recent.map((b) => b.h));
  const baseLow = Math.min(...recent.map((b) => b.l));
  const baseDepthPct = baseHigh > 0 ? ((baseHigh - baseLow) / baseHigh) * 100 : 0;
  // base length: days since price was > 5% below baseHigh? approximate: count trailing days within 8% of baseHigh
  let baseLength = 0;
  for (let i = bars.length - 1; i >= 0; i--) {
    if (bars[i].c >= baseHigh * 0.92) baseLength++; else break;
  }
  // tightness: close range last 5-10 / ATR
  const last5closes = bars.slice(-10).map((b) => b.c);
  const closeRange = last5closes.length ? Math.max(...last5closes) - Math.min(...last5closes) : 0;
  const tightness = atr14 > 0 ? closeRange / atr14 : 0;

  // resistance touches: count bars in last 40 whose high within 1% of baseHigh
  let resistanceTouches = 0;
  for (const b of bars.slice(-40)) {
    if (Math.abs(b.h - baseHigh) / baseHigh <= 0.01) resistanceTouches++;
  }

  // CLV
  const clv = last.h > last.l ? (last.c - last.l) / (last.h - last.l) : 0.5;
  // body vs wick ratio
  const body = Math.abs(last.c - last.o);
  const upperWick = last.h - Math.max(last.o, last.c);
  const lowerWick = Math.min(last.o, last.c) - last.l;
  const bodyWickRatio = (upperWick + lowerWick) > 0 ? body / (upperWick + lowerWick) : 1;

  // circuit flags last 10 days
  let recentCircuitUp = false, recentCircuitDown = false, gapRisk = false;
  for (const b of bars.slice(-10)) {
    const pct = b.o > 0 ? ((b.c - b.o) / b.o) * 100 : 0;
    if (pct >= 9.5) recentCircuitUp = true;
    if (pct <= -9.5) recentCircuitDown = true;
    if (b.o > 0 && Math.abs((b.o - (bars[bars.indexOf(b) - 1]?.c ?? b.o)) / (bars[bars.indexOf(b) - 1]?.c ?? b.o)) * 100 >= 8) gapRisk = true;
  }

  return {
    ema10,
    ema21,
    sma50,
    sma200,
    sma50Slope10: sma50 - sma50prev10,
    sma200Slope20: sma200 - sma200prev20,
    atr14,
    atrPct: last.c > 0 ? (atr14 / last.c) * 100 : 0,
    rsi14,
    volRatio,
    upDownVolRatio5,
    high20,
    high55,
    high252,
    low20,
    low55,
    low252,
    distFrom52wHighPct,
    rs20,
    rs60,
    rs120,
    rsLineNewHigh60,
    rsPercentile: 50, // filled later across universe
    atrRatio10_50: atrRatio10_50,
    range7vs20,
    bbBandwidthPct,
    baseLength,
    baseDepthPct,
    tightness,
    resistanceTouches,
    closeLocationValue: clv,
    bodyWickRatio,
    recentCircuitUp,
    recentCircuitDown,
    gapRisk,
  };
}

export function assignRsPercentiles(snaps: { symbol: string; snap: IndicatorSnapshot }[]): void {
  const sorted = [...snaps].sort((a, b) => a.snap.rs60 - b.snap.rs60);
  sorted.forEach((x, i) => {
    x.snap.rsPercentile = ((i + 1) / sorted.length) * 100;
  });
}