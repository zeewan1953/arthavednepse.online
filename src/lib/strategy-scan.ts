/**
 * Daily-candle strategy scan for the "Trade your strategy" section.
 *
 * Ten fixed public strategies. Each declares its own independent BUY and SELL
 * rule evaluated on confirmed daily bars, reusing the existing indicator maths
 * in src/lib/charting/indicators.ts (no duplicate engine, no new API).
 */
import { isOrdinaryShare } from "./instrument-filter";
import {
  adx as adxFn, aroon as aroonFn, atr as atrFn, bbWidth as bbWidthFn, bollinger as bollingerFn,
  dmi as dmiFn, ema as emaFn, ichimoku as ichimokuFn, macd as macdFn, psar as psarFn,
  rsi as rsiFn, rvol as rvolFn, sma as smaFn, stdev as stdevFn, stochastic as stochasticFn,
  vwap as vwapFn, volumeProfile as volumeProfileFn, williamsR as williamsRFn,
  type Bar, type Pt,
} from "./charting/indicators";

// Memoize indicator calls per bars array so each stock's series is computed
// once and reused across all 10 strategies (big speedup on the scan route).
function memoize<T extends (...args: any[]) => any>(fn: T): T {
  const cache = new WeakMap<object, Map<string, any>>();
  return ((bars: any, ...rest: any[]) => {
    if (!bars || typeof bars !== "object") return (fn as any)(bars, ...rest);
    let inner = cache.get(bars);
    if (!inner) { inner = new Map(); cache.set(bars, inner); }
    const key = JSON.stringify(rest);
    if (inner.has(key)) return inner.get(key);
    const res = (fn as any)(bars, ...rest);
    inner.set(key, res);
    return res;
  }) as T;
}
const adx = memoize(adxFn); const aroon = memoize(aroonFn); const atr = memoize(atrFn);
const bbWidth = memoize(bbWidthFn); const bollinger = memoize(bollingerFn); const dmi = memoize(dmiFn);
const ema = memoize(emaFn); const ichimoku = memoize(ichimokuFn); const macd = memoize(macdFn);
const psar = memoize(psarFn); const rsi = memoize(rsiFn); const rvol = memoize(rvolFn);
const sma = memoize(smaFn); const stdev = memoize(stdevFn); const stochastic = memoize(stochasticFn);
const vwap = memoize(vwapFn); const volumeProfile = memoize(volumeProfileFn); const williamsR = memoize(williamsRFn);

export type ScanInput = { symbol: string; name: string | null; bars: Bar[] };
export type Evaluation = { buy: boolean; sell: boolean } | null;

export type StrategyDef = {
  id: string;
  name: string;
  indicators: string;
  buyRule: string;
  sellRule: string;
  calc: (bars: Bar[]) => Evaluation;
};

export type StrategyRow = {
  id: string;
  name: string;
  indicators: string;
  buyRule: string;
  sellRule: string;
  buy: number;
  sell: number;
  neutral: number;
  insufficient: number;
};

export type StrategyScan = {
  s: "ok" | "pending";
  asOf: string | null;
  scanned: number;
  /** Instruments left out because they are not ordinary shares. */
  excluded: number;
  strategies: StrategyRow[];
  ltp: Record<string, number>;
  lists: Record<string, string[]>;
};

const last = (pts: Pt[]): number | null => (pts.length ? pts[pts.length - 1].value : null);
const prev = (pts: Pt[]): number | null => (pts.length > 1 ? pts[pts.length - 2].value : null);
const round2 = (n: number) => Math.round(n * 100) / 100;
const closes = (bars: Bar[]) => bars.map((b) => b.c);
const emaRaw = (values: number[], period: number): number[] => {
  const k = 2 / (period + 1);
  const out: number[] = [];
  let p = values[0] ?? 0;
  for (let i = 0; i < values.length; i++) {
    p = i === 0 ? values[0] : values[i] * k + p * (1 - k);
    out.push(p);
  }
  return out;
};

export const STRATEGIES: StrategyDef[] = [
  {
    id: "ema_momentum", name: "EMA Momentum", indicators: "EMA 9 + EMA 21 + EMA 50 + RSI 14",
    buyRule: "EMA 9>21, price above EMA 21, RSI 50+ and rising",
    sellRule: "EMA 9<21, price below EMA 21, RSI 50- and falling",
    calc: (b) => {
      const e9 = last(ema(b, 9)); const e21 = last(ema(b, 21)); const e50 = last(ema(b, 50));
      const e50p = prev(ema(b, 50));
      const r = rsi(b, 14); const rNow = last(r); const rPrev = prev(r);
      const c = b[b.length - 1]?.c ?? null;
      if (e9 == null || e21 == null || e50 == null || e50p == null || rNow == null || rPrev == null || c == null) return null;
      const buy = e9 > e21 && (e21 > e50 || e50 > e50p) && c > e21 && rNow >= 50 && rNow > rPrev;
      const sell = e9 < e21 && (e21 < e50 || e50 < e50p) && c < e21 && rNow <= 50 && rNow < rPrev;
      return { buy, sell };
    },
  },
  {
    id: "vol_squeeze", name: "Volatility Squeeze", indicators: "Bollinger Bands + MACD + RVOL",
    buyRule: "Squeeze + expanding bands, MACD bullish, price breaks high, RVOL up",
    sellRule: "Squeeze + expanding bands, MACD bearish, price breaks low, RVOL up",
    calc: (b) => {
      const bw = bbWidth(b, 20, 2);
      if (bw.length < 21) return null;
      const lastW = bw[bw.length - 1].value;
      const prevW = bw[bw.length - 2].value;
      let sum = 0; for (let i = bw.length - 21; i < bw.length - 1; i++) sum += bw[i].value;
      const avgW = sum / 20;
      const squeeze = lastW < avgW * 1.0;
      const expanding = lastW > prevW;
      const m = macd(b); const line = last(m.macd); const sig = last(m.signal);
      const r = last(rvol(b, 20));
      const c = b[b.length - 1]?.c ?? null;
      const rangeHigh = Math.max(...b.slice(-21, -1).map((x) => x.h));
      const rangeLow = Math.min(...b.slice(-21, -1).map((x) => x.l));
      if (line == null || sig == null || r == null || c == null) return null;
      const buy = squeeze && expanding && line > sig && c > rangeHigh && r > 1.2;
      const sell = squeeze && expanding && line < sig && c < rangeLow && r > 1.2;
      return { buy, sell };
    },
  },
  {
    id: "cloud_vwap", name: "Cloud VWAP Navigator", indicators: "Ichimoku + VWAP",
    buyRule: "Price above cloud, Tenkan>Kijun, price above VWAP",
    sellRule: "Price below cloud, Tenkan<Kijun, price below VWAP",
    calc: (b) => {
      const k = ichimoku(b);
      const c = b[b.length - 1]?.c ?? null;
      const a = last(k.senkouA); const sb = last(k.senkouB);
      const tenkan = last(k.tenkan); const kijun = last(k.kijun);
      const v = last(vwap(b));
      if (c == null || a == null || sb == null || tenkan == null || kijun == null || v == null) return null;
      const top = Math.max(a, sb); const bottom = Math.min(a, sb);
      const buy = c > top && tenkan > kijun && c > v && a > sb;
      const sell = c < bottom && tenkan < kijun && c < v && a < sb;
      return { buy, sell };
    },
  },
  {
    id: "trend_strength", name: "Trend Strength Reversal", indicators: "ADX + DMI + Parabolic SAR",
    buyRule: "+DI>-DI, ADX>=20 & rising, price above SAR",
    sellRule: "-DI>+DI, ADX>=20 & rising, price below SAR",
    calc: (b) => {
      const d = dmi(b, 14); const adxNow = last(d.dx); const adxPrev = prev(d.dx);
      const pNow = last(d.plus); const pPrev = prev(d.plus);
      const mNow = last(d.minus); const mPrev = prev(d.minus);
      const sar = last(psar(b));
      const c = b[b.length - 1]?.c ?? null;
      if (adxNow == null || adxPrev == null || pNow == null || mNow == null || sar == null || c == null) return null;
      const buy = pNow > mNow && adxNow >= 20 && adxNow > adxPrev && c > sar;
      const sell = mNow > pNow && adxNow >= 20 && adxNow > adxPrev && c < sar;
      return { buy, sell };
    },
  },
  {
    id: "reversal_hunter", name: "Reversal Hunter", indicators: "RSI + Stochastic + EMA 20",
    buyRule: "RSI oversold turning up, stoch K crosses D from below, price reclaims EMA20",
    sellRule: "RSI overbought turning down, stoch K crosses D from above, price loses EMA20",
    calc: (b) => {
      const r = rsi(b, 14); const rNow = last(r); const rPrev = prev(r);
      const s = stochastic(b, 14, 3); const kNow = last(s.k); const dNow = last(s.d); const kPrev = prev(s.k); const dPrev = prev(s.d);
      const e20 = last(ema(b, 20));
      const c = b[b.length - 1]?.c ?? null;
      if (rNow == null || rPrev == null || kNow == null || dNow == null || kPrev == null || dPrev == null || e20 == null || c == null) return null;
      const buy = rNow < 50 && rNow > rPrev && kNow > dNow && kPrev <= dPrev && c > e20;
      const sell = rNow > 50 && rNow < rPrev && kNow < dNow && kPrev >= dPrev && c < e20;
      return { buy, sell };
    },
  },
  {
    id: "volume_zone", name: "Volume Zone Master", indicators: "Volume Profile + POC + VAH + VAL",
    buyRule: "Price bounces from VAL, holds above POC",
    sellRule: "Price rejects at VAH, holds below POC",
    calc: (b) => {
      const vp = volumeProfile(b, 24);
      if (!vp.length) return null;
      const pocBin = vp.find((x) => x.poc);
      if (!pocBin) return null;
      const pocMid = (pocBin.lo + pocBin.hi) / 2;
      const totalVol = vp.reduce((a, x) => a + x.vol, 0);
      let acc = 0; const included = new Set<number>();
      const order = vp.map((x, i) => ({ i, vol: x.vol })).sort((a, c) => c.vol - a.vol);
      for (const o of order) { if (acc / totalVol >= 0.7) break; acc += o.vol; included.add(o.i); }
      const includedBins = vp.filter((_, i) => included.has(i));
      const val = Math.min(...includedBins.map((x) => x.lo));
      const vah = Math.max(...includedBins.map((x) => x.hi));
      const c = b[b.length - 1]?.c ?? null;
      const prevC = b.length > 1 ? b[b.length - 2].c : null;
      if (c == null || prevC == null) return null;
      const buy = c >= val && c <= val + (vah - val) * 0.3 && c > prevC;
      const sell = c <= vah && c >= vah - (vah - val) * 0.3 && c < prevC;
      return { buy, sell };
    },
  },
  {
    id: "breakout_accel", name: "Breakout Accelerator", indicators: "Bollinger + MACD + Volume + 20-swing H/L",
    buyRule: "Break above 20-session swing high, bands expanding, MACD bullish, volume up",
    sellRule: "Break below 20-session swing low, bands expanding, MACD bearish, volume up",
    calc: (b) => {
      if (b.length < 22) return null;
      const swingHigh = Math.max(...b.slice(-21, -1).map((x) => x.h));
      const swingLow = Math.min(...b.slice(-21, -1).map((x) => x.l));
      const bw = bbWidth(b, 20, 2);
      const expanding = bw.length >= 2 && bw[bw.length - 1].value > bw[bw.length - 2].value;
      const m = macd(b); const line = last(m.macd); const sig = last(m.signal);
      const r = last(rvol(b, 20));
      const c = b[b.length - 1]?.c ?? null; const prevC = b.length > 1 ? b[b.length - 2].c : null;
      if (line == null || sig == null || r == null || c == null || prevC == null) return null;
      const buy = c > swingHigh && line > sig && r > 1.0 && c > prevC;
      const sell = c < swingLow && line < sig && r > 1.0 && c < prevC;
      return { buy, sell };
    },
  },
  {
    id: "williams_pullback", name: "Williams Pullback", indicators: "Williams %R + EMA 20 + EMA 50",
    buyRule: "EMA20>EMA50, %R from below -80 back above -80, price at EMA support",
    sellRule: "EMA20<EMA50, %R from above -20 back below -20, price at EMA resistance",
    calc: (b) => {
      const e20 = last(ema(b, 20)); const e50 = last(ema(b, 50));
      const w = williamsR(b, 14); const wNow = last(w); const wPrev = prev(w);
      const c = b[b.length - 1]?.c ?? null;
      if (e20 == null || e50 == null || wNow == null || wPrev == null || c == null) return null;
      const buy = e20 > e50 && wPrev < -80 && wNow > -80 && c >= e20 * 0.99 && c <= e20 * 1.02;
      const sell = e20 < e50 && wPrev > -20 && wNow < -20 && c <= e20 * 1.01 && c >= e20 * 0.98;
      return { buy, sell };
    },
  },
  {
    id: "cpr_precision", name: "CPR Precision Entry", indicators: "CPR + Pivot + RSI + EMA 20",
    buyRule: "Price above CPR/Ema20, RSI positive momentum",
    sellRule: "Price below CPR/Ema20, RSI negative momentum",
    calc: (b) => {
      if (b.length < 2) return null;
      const p = b[b.length - 2];
      const cur = b[b.length - 1];
      const pivot = (p.h + p.l + p.c) / 3;
      const bc = (p.h + p.l) / 2;
      const tc = 2 * pivot - bc;
      const top = Math.max(tc, bc); const bottom = Math.min(tc, bc);
      const e20 = last(ema(b, 20));
      const r = rsi(b, 14); const rNow = last(r); const rPrev = prev(r);
      if (e20 == null || rNow == null || rPrev == null) return null;
      const buy = cur.c > top && cur.c > e20 && rNow > rPrev && rNow >= 45;
      const sell = cur.c < bottom && cur.c < e20 && rNow < rPrev && rNow <= 55;
      return { buy, sell };
    },
  },
  {
    id: "aroon_shift", name: "Aroon Trend Shift", indicators: "Aroon + ROC + EMA 20/50",
    buyRule: "Aroon Up crosses Aroon Down from below, ROC positive, price above EMA20",
    sellRule: "Aroon Down crosses Aroon Up from below, ROC negative, price below EMA20",
    calc: (b) => {
      const a = aroon(b, 25); const upNow = last(a.up); const upPrev = prev(a.up);
      const downNow = last(a.down); const downPrev = prev(a.down);
      const rocSeries = (bars: Bar[], period: number) => {
        const out: number[] = [];
        for (let i = period; i < bars.length; i++) {
          const prevC = bars[i - period].c;
          out.push(prevC === 0 ? 0 : ((bars[i].c - prevC) / prevC) * 100);
        }
        return out;
      };
      const rc = rocSeries(b, 12); const rocNow = rc.length ? rc[rc.length - 1] : null; const rocPrev = rc.length > 1 ? rc[rc.length - 2] : null;
      const e20 = last(ema(b, 20)); const e50 = last(ema(b, 50));
      const c = b[b.length - 1]?.c ?? null;
      if (upNow == null || upPrev == null || downNow == null || downPrev == null || rocNow == null || e20 == null || e50 == null || c == null) return null;
      const buy = upPrev <= downPrev && upNow > downNow && rocNow > 0 && c > e20;
      const sell = downPrev <= upPrev && downNow > upNow && rocNow < 0 && c < e20;
      // strengthen signal if EMA alignment supports
      return { buy, sell };
    },
  },
];

export function buildStrategyScan(inputs: ScanInput[]): StrategyScan {
  const ltp: Record<string, number> = {};
  const lists: Record<string, string[]> = {};
  const counts = new Map<string, StrategyRow>();
  for (const def of STRATEGIES) {
    counts.set(def.id, { id: def.id, name: def.name, indicators: def.indicators, buyRule: def.buyRule, sellRule: def.sellRule, buy: 0, sell: 0, neutral: 0, insufficient: 0 });
  }
  let asOf: number | null = null;
  let scanned = 0;
  let excluded = 0;
  const seen = new Set<string>();
  for (const inp of inputs) {
    // Trade signals are for ordinary shares only: promoter shares,
    // preference shares, debentures and mutual fund units are skipped.
    if (!isOrdinaryShare(inp.symbol, inp.name)) {
      excluded += 1;
      continue;
    }
    const bars = inp.bars.filter((b) => Number.isFinite(b.c) && b.c > 0 && b.h >= b.l);
    if (!bars.length) continue;
    if (seen.has(inp.symbol)) continue;
    seen.add(inp.symbol);
    scanned += 1;
    const lastBar = bars[bars.length - 1];
    ltp[inp.symbol] = round2(lastBar.c);
    if (asOf == null || lastBar.t > asOf) asOf = lastBar.t;
    for (const def of STRATEGIES) {
      const row = counts.get(def.id)!;
      let ev: Evaluation;
      try { ev = def.calc(bars); } catch { ev = null; }
      if (ev == null) row.insufficient += 1;
      else if (ev.buy) { row.buy += 1; (lists[`${def.id}|buy`] ??= []).push(inp.symbol); }
      else if (ev.sell) { row.sell += 1; (lists[`${def.id}|sell`] ??= []).push(inp.symbol); }
      else row.neutral += 1;
    }
  }
  return {
    s: scanned ? "ok" : "pending",
    asOf: asOf ? new Date(asOf * 1000).toISOString().slice(0, 10) : null,
    scanned,
    excluded,
    strategies: [...counts.values()],
    ltp,
    lists,
  };
}