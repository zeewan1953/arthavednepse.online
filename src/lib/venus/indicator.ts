import type { Bar } from "../scanner2/types";
import type { EntryDecision, MarketState } from "../scanner2/entry";

export const VENUS_RULES_VERSION = "venus-supertrend-tma-dma-2026-12-v1";

export const SUPERTREND_ATR_LEN = 10;
export const SUPERTREND_MULT = 1.5;
export const TMA_PERIOD = 20;
export const DMA_PERIOD = 20;
export const DMA_SHIFT = 10;
export const SIGNAL_LOOKBACK = 3;

export type IndicatorPoint = {
  supertrend: number;
  trend: "BULL" | "BEAR";
  tma: number;
  dma: number;
  atr: number;
  close: number;
};

function sma(values: number[], len: number): number[] {
  const out: number[] = [];
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= len) sum -= values[i - len];
    out.push(i >= len - 1 ? sum / len : values[i]);
  }
  return out;
}

function atrSeries(bars: Bar[], len: number): number[] {
  const out: number[] = [];
  const trs: number[] = [];
  let sum = 0;
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    const p = bars[i - 1];
    const tr = p ? Math.max(b.h - b.l, Math.abs(b.h - p.c), Math.abs(b.l - p.c)) : b.h - b.l;
    trs.push(tr);
    sum += tr;
    if (i >= len) sum -= trs[i - len];
    out.push(i >= len - 1 ? sum / len : 0);
  }
  return out;
}

export function supertrendSeries(bars: Bar[]): { supertrend: number[]; trend: ("BULL" | "BEAR")[] } {
  const atr = atrSeries(bars, SUPERTREND_ATR_LEN);
  const st: number[] = [];
  const tr: ("BULL" | "BEAR")[] = [];
  let finalUpper = 0;
  let finalLower = 0;
  let prevTrend: "BULL" | "BEAR" = "BULL";
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    const basicUpper = (b.h + b.l) / 2 + SUPERTREND_MULT * (atr[i] || 0);
    const basicLower = (b.h + b.l) / 2 - SUPERTREND_MULT * (atr[i] || 0);
    if (i === 0) {
      finalUpper = basicUpper;
      finalLower = basicLower;
      st.push(finalLower);
      tr.push("BULL");
      prevTrend = "BULL";
      continue;
    }
    finalUpper = basicUpper < finalUpper || bars[i - 1].c > finalUpper ? basicUpper : finalUpper;
    finalLower = basicLower > finalLower || bars[i - 1].c < finalLower ? basicLower : finalLower;
    let trend: "BULL" | "BEAR";
    if (prevTrend === "BEAR" && b.c > finalUpper) trend = "BULL";
    else if (prevTrend === "BULL" && b.c < finalLower) trend = "BEAR";
    else trend = prevTrend;
    const value = trend === "BULL" ? finalLower : finalUpper;
    st.push(value);
    tr.push(trend);
    prevTrend = trend;
  }
  return { supertrend: st, trend: tr };
}

export function indicatorPoints(bars: Bar[]): (IndicatorPoint | null)[] {
  if (!bars.length) return [];
  const atr = atrSeries(bars, SUPERTREND_ATR_LEN);
  const { supertrend, trend } = supertrendSeries(bars);
  const closes = bars.map((b) => b.c);
  const tmaRaw = sma(sma(closes, TMA_PERIOD), TMA_PERIOD);
  const dmaRaw = sma(closes, DMA_PERIOD);
  // DMA is the simple moving average shifted backwards (lagged).
  const dma: number[] = dmaRaw.map((_, i) => (i - DMA_SHIFT >= 0 ? dmaRaw[i - DMA_SHIFT] : dmaRaw[0]));
  const out: (IndicatorPoint | null)[] = [];
  for (let i = 0; i < bars.length; i++) {
    if (i < SUPERTREND_ATR_LEN + 2) { out.push(null); continue; }
    if (atr[i] <= 0) { out.push(null); continue; }
    out.push({
      supertrend: supertrend[i],
      trend: trend[i],
      tma: tmaRaw[i],
      dma: dma[i],
      atr: atr[i],
      close: closes[i],
    });
  }
  return out;
}

export type VenusSignalKind = "BUY" | "SELL";

export function classifySignal(points: (IndicatorPoint | null)[], i: number): VenusSignalKind | null {
  const f = points[i];
  const prev = i > 0 ? points[i - 1] : null;
  if (!f) return null;
  // Buy: supertrend bullish AND (TMA above DMA or recent crossover up).
  if (f.trend === "BULL") {
    let crossover = false;
    for (let j = Math.max(1, i - SIGNAL_LOOKBACK + 1); j <= i; j++) {
      const a = points[j];
      const b = points[j - 1];
      if (a && b && b.tma <= b.dma && a.tma > a.dma) { crossover = true; break; }
    }
    if (f.tma >= f.dma || crossover) return "BUY";
  }
  // Sell: supertrend bearish OR TMA below DMA (or crossover down).
  if (f.trend === "BEAR") return "SELL";
  if (f.tma < f.dma) {
    let crossDown = false;
    for (let j = Math.max(1, i - SIGNAL_LOOKBACK + 1); j <= i; j++) {
      const a = points[j];
      const b = points[j - 1];
      if (a && b && b.tma >= b.dma && a.tma < a.dma) { crossDown = true; break; }
    }
    if (crossDown || f.tma < f.dma) return "SELL";
  }
  return null;
}

export function evaluateVenus(
  bars: Bar[],
  points: (IndicatorPoint | null)[],
  i: number,
  market: { state: MarketState; return60: number } | undefined,
): EntryDecision | null {
  if (!market || market.state === "BEAR") return null;
  const b = bars[i];
  const f = points[i];
  if (!b || !f || b.c < 10) return null;
  if (classifySignal(points, i) !== "BUY") return null;
  const atr = f.atr;
  if (atr <= 0) return null;
  const stop = f.supertrend > 0 && f.supertrend < b.c ? f.supertrend : b.c - 1.5 * atr;
  const risk = b.c - stop;
  if (risk <= 0) return null;
  const riskPct = (risk / b.c) * 100;
  if (riskPct < 0.5 || riskPct > 12) return null;
  const high = b.c + 0.25 * atr;
  const low = b.c - 0.25 * atr;
  const scoreParts = { trend: 25, rs: 10, setup: 25, volume: 10, rr: 8, liquidity: 10, penalties: market.state === "NEUTRAL" ? -3 : 0, total: 0 };
  scoreParts.total = Math.min(100, scoreParts.trend + scoreParts.rs + scoreParts.setup + scoreParts.volume + scoreParts.rr + scoreParts.liquidity + scoreParts.penalties);
  return {
    setup: "TREND_PULLBACK",
    orderType: "OPEN_ZONE",
    stage: "CONFIRMED",
    score: scoreParts.total,
    close: b.c,
    trigger: b.c,
    entryLow: low,
    entryHigh: high,
    stop,
    target1: b.c + 1.2 * risk,
    target2: b.c + 2.5 * risk,
    atr,
    date: b.date,
    scoreParts,
    reasons: [
      "Supertrend (ATR10 x1.5) is bullish",
      "TMA (double smoothed) is above DMA (lagged SMA)",
      "Trend and session filters passed",
    ],
  };
}

export function isSellSignal(points: (IndicatorPoint | null)[], i: number): boolean {
  return classifySignal(points, i) === "SELL";
}
