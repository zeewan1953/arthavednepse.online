import { ema, rsi, macd, adx, atr, roc, obv, mfi, cmf, type Bar as IndBar } from "@/lib/charting/indicators";

export type Bar = { tradeDate: string; open: number | null; high: number | null; low: number | null; close: number | null; volume: number | null };

function toInd(bars: Bar[]): IndBar[] {
  return bars.map((b, i) => ({
    t: Math.floor(new Date(b.tradeDate + "T00:00:00Z").getTime() / 1000),
    o: b.open ?? 0, h: b.high ?? 0, l: b.low ?? 0, c: b.close ?? 0, v: b.volume ?? 0,
  }));
}
export type Result = { metrics: Record<string, number | string | null>; signal: string; score: number; extra?: any };

const last = (a: any[]) => a.length ? a[a.length - 1] : null;
const num = (v: any) => (typeof v === "number" && Number.isFinite(v) ? v : null);

export function compute(system: string, bars: Bar[]): Result {
  const n = bars.length;
  const closes = bars.map(b => b.close ?? 0);
  const highs = bars.map(b => b.high ?? 0);
  const lows = bars.map(b => b.low ?? 0);
  const vols = bars.map(b => b.volume ?? 0);
  const close = last(closes) ?? 0;
  const empty: Result = { metrics: { bars: n }, signal: "Pending", score: 0 };

  if (n < 20) return empty;

  const ib = toInd(bars);
  const e20 = ema(ib, 20); const e50 = ema(ib, 50); const e200 = ema(ib, 200);
  const r14 = rsi(ib, 14); const a14 = atr(ib, 14); const m = macd(ib);
  const ad = adx(ib, 14); const rc = roc(ib, 12);
  const lv = (a: any[]) => { const x = last(a); return (x && typeof x === "object" && "value" in x) ? x.value : x; };

  const E20 = num(lv(e20)); const E50 = num(lv(e50)); const E200 = num(lv(e200));
  const R14 = num(lv(r14)); const A14 = num(lv(a14));
  const MACD = m.macd.length ? num(lv(m.macd)) : null;
  const MACDS = m.signal.length ? num(lv(m.signal)) : null;
  const ADX = ad.adx.length ? num(lv(ad.adx)) : null;
  const PDI = ad.plusDi.length ? num(lv(ad.plusDi)) : null;
  const MDI = ad.minusDi.length ? num(lv(ad.minusDi)) : null;
  const ROC12 = num(lv(rc));

  switch (system) {
    case "trend-momentum": {
      const bias = E20 && E50 && close > E20 && E20 > E50 ? "Bullish" : (E20 && E50 && close < E20 && E20 < E50 ? "Bearish" : "Neutral");
      const score = (bias === "Bullish" ? 60 : bias === "Bearish" ? 20 : 40) + (R14 ?? 50) * 0.2;
      return { metrics: { close, ema20: E20, ema50: E50, ema200: E200, rsi14: R14, macd: MACD, macdSignal: MACDS, adx: ADX, plusDI: PDI, minusDI: MDI, roc12: ROC12, trend: bias }, signal: bias, score: Math.round(score) };
    }
    case "volatility-range": {
      const atrPct = A14 && close ? (A14 / close) * 100 : null;
      const ranges = bars.slice(-7).map(b => (b.high ?? 0) - (b.low ?? 0));
      const nr7 = ranges.length >= 7 && ranges[ranges.length-1] === Math.min(...ranges);
      const nr4 = ranges.length >= 4 && ranges[ranges.length-1] === Math.min(...ranges.slice(-4));
      const comp = atrPct !== null && atrPct < 2 ? "Compressed" : "Normal";
      // BBW
      const win = bars.slice(-20).map(b => b.close ?? 0);
      const mean = win.length ? win.reduce((a,v)=>a+v,0)/win.length : 0;
      const sd = win.length ? Math.sqrt(win.reduce((a,v)=>a+(v-mean)**2,0)/win.length) : 0;
      const bbw = mean ? (4*sd/mean)*100 : null;
      // contraction score 0-100
      let score = 0;
      if (atrPct !== null) { if (atrPct < 1.5) score += 40; else if (atrPct < 2.5) score += 20; else if (atrPct < 4) score += 10; }
      if (nr7) score += 25;
      if (nr4) score += 15;
      if (bbw !== null && bbw < 5) score += 20;
      const signal = nr7 ? "NR7" : (nr4 ? "NR4" : (comp === "Compressed" ? "Compressed" : "Normal"));
      return { metrics: { close, atr14: A14, atrPct: atrPct ? Math.round(atrPct*100)/100 : null, bbw: bbw ? Math.round(bbw*100)/100 : null, nr4: nr4 ? 1 : 0, nr7: nr7 ? 1 : 0, compression: comp, contractionScore: score }, signal, score };
    }
    case "structure": {
      // swing highs/lows via 5-bar pivot
      let sh = 0, sl = 0;
      for (let i = 2; i < n - 2; i++) {
        const h = bars[i].high ?? 0;
        if (h > (bars[i-1].high ?? 0) && h > (bars[i-2].high ?? 0) && h > (bars[i+1].high ?? 0) && h > (bars[i+2].high ?? 0)) sh++;
        const l = bars[i].low ?? 0;
        if (l < (bars[i-1].low ?? 0) && l < (bars[i-2].low ?? 0) && l < (bars[i+1].low ?? 0) && l < (bars[i+2].low ?? 0)) sl++;
      }
      const trend = E20 && E50 && close > E20 && E20 > E50 ? "Uptrend" : (E20 && E50 && close < E20 && E20 < E50 ? "Downtrend" : "Range");
      return { metrics: { close, swingHighs: sh, swingLows: sl, trend }, signal: trend, score: trend === "Uptrend" ? 70 : trend === "Downtrend" ? 30 : 50 };
    }
    case "candles": {
      const last2 = bars.slice(-2);
      const b = last2[last2.length-1];
      const body = Math.abs((b.close ?? 0) - (b.open ?? 0));
      const range = (b.high ?? 0) - (b.low ?? 0);
      const bodyPct = range ? body / range : 0;
      const upperWick = (b.high ?? 0) - Math.max(b.open ?? 0, b.close ?? 0);
      const lowerWick = Math.min(b.open ?? 0, b.close ?? 0) - (b.low ?? 0);
      let pattern = "None";
      if (bodyPct < 0.1) pattern = "Doji";
      else if (lowerWick > body * 2 && upperWick < body * 0.5) pattern = "Hammer";
      else if (upperWick > body * 2 && lowerWick < body * 0.5) pattern = "Shooting Star";
      if (last2.length === 2) {
        const p = last2[0];
        if ((p.close ?? 0) < (p.open ?? 0) && (b.close ?? 0) > (b.open ?? 0) && (b.open ?? 0) <= (p.close ?? 0) && (b.close ?? 0) >= (p.open ?? 0)) pattern = "Bullish Engulfing";
        if ((p.close ?? 0) > (p.open ?? 0) && (b.close ?? 0) < (b.open ?? 0) && (b.open ?? 0) >= (p.close ?? 0) && (b.close ?? 0) <= (p.open ?? 0)) pattern = "Bearish Engulfing";
      }
      return { metrics: { close, bodyPct: Math.round(bodyPct*100)/100, upperWick, lowerWick, pattern }, signal: pattern, score: pattern.includes("Engulfing") ? 75 : (pattern === "Hammer" ? 70 : 50) };
    }
    case "zones": {
      const width = A14 ? A14 * 0.5 : close * 0.01;
      // supports: local minima clustered
      const supports: number[] = []; const resistances: number[] = [];
      for (let i = 2; i < n - 2; i++) {
        const li = bars[i].low ?? 0; const hi2 = bars[i].high ?? 0;
        if (li <= (bars[i-1].low ?? 0) && li <= (bars[i-2].low ?? 0) && li <= (bars[i+1].low ?? 0) && li <= (bars[i+2].low ?? 0)) supports.push(li);
        if (hi2 >= (bars[i-1].high ?? 0) && hi2 >= (bars[i-2].high ?? 0) && hi2 >= (bars[i+1].high ?? 0) && hi2 >= (bars[i+2].high ?? 0)) resistances.push(hi2);
      }
      const topSupport = supports.length ? Math.max(...supports.filter(x => x < close)) : null;
      const topResist = resistances.length ? Math.min(...resistances.filter(x => x > close)) : null;
      return { metrics: { close, zoneWidth: width, supports: supports.length, resistances: resistances.length, topSupport, topResist }, signal: topSupport && topResist ? "Range" : "Trend", score: 55, extra: { supports, resistances } };
    }
    case "fibonacci": {
      const hi = Math.max(...highs.slice(-60)); const lo = Math.min(...lows.slice(-60));
      const diff = hi - lo;
      const levels = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.272, 1.618].map(l => Math.round((lo + diff * l) * 100) / 100);
      const nearest = levels.reduce((a, b) => Math.abs(b - close) < Math.abs(a - close) ? b : a);
      return { metrics: { close, swingHigh: hi, swingLow: lo, nearestLevel: nearest }, signal: close > (hi+lo)/2 ? "Uptrend" : "Downtrend", score: 55, extra: { levels } };
    }
    case "volume-flow": {
      const obvArr = obv(ib); const mfiArr = mfi(ib, 14); const cmfArr = cmf(ib, 20);
      const OBV = num(lv(obvArr)); const MFI = num(lv(mfiArr)); const CMF = num(lv(cmfArr));
      const avgVol = vols.slice(-20).reduce((a,b)=>a+b,0)/20;
      const rvol = avgVol ? (vols[n-1] / avgVol) : null;
      const spike = rvol !== null && rvol > 2;
      return { metrics: { close, rvol: rvol ? Math.round(rvol*100)/100 : null, obv: OBV, mfi: MFI, cmf: CMF, volumeSpike: spike ? 1 : 0 }, signal: spike ? "Spike" : (MFI && MFI > 80 ? "Overbought" : (MFI && MFI < 20 ? "Oversold" : "Normal")), score: spike ? 75 : 50 };
    }
    case "breakout-retest": {
      const hi20 = Math.max(...highs.slice(-20)); const lo20 = Math.min(...lows.slice(-20));
      const brokeUp = close > hi20 * 0.999;
      const brokeDown = close < lo20 * 1.001;
      const vol = vols[n-1]; const avgVol = vols.slice(-20).reduce((a,b)=>a+b,0)/20;
      const volConfirm = avgVol ? vol / avgVol > 1.5 : false;
      const status = brokeUp ? (volConfirm ? "Breakout Confirmed" : "Breakout Unconfirmed") : (brokeDown ? "Breakdown" : "No Breakout");
      return { metrics: { close, resistance20: hi20, support20: lo20, volumeConfirm: volConfirm ? 1 : 0, status }, signal: status, score: brokeUp && volConfirm ? 80 : (brokeDown ? 25 : 50) };
    }
    case "chart-patterns": {
      // double top/bottom detection
      const recent = bars.slice(-60);
      const highs2 = recent.map(b => b.high ?? 0);
      const lows2 = recent.map(b => b.low ?? 0);
      const maxH = Math.max(...highs2); const minL = Math.min(...lows2);
      const topIdx = highs2.indexOf(maxH);
      // second high within 2% near top
      const secondHigh = highs2.filter((h, i) => i !== topIdx && Math.abs(h - maxH) / maxH < 0.02).length > 0;
      const doubleTop = secondHigh && topIdx < highs2.length - 5;
      const bottomIdx = lows2.indexOf(minL);
      const secondLow = lows2.filter((l, i) => i !== bottomIdx && Math.abs(l - minL) / minL < 0.02).length > 0;
      const doubleBottom = secondLow;
      const pattern = doubleTop ? "Double Top" : (doubleBottom ? "Double Bottom" : "None");
      return { metrics: { close, pattern, doubleTop: doubleTop?1:0, doubleBottom: doubleBottom?1:0 }, signal: pattern, score: doubleTop ? 30 : (doubleBottom ? 75 : 50) };
    }
    case "smart-money": {
      // FVG detection
      let fvgBull = 0, fvgBear = 0;
      for (let i = 2; i < n; i++) {
        if ((bars[i-2].high ?? 0) < (bars[i].low ?? 0)) fvgBull++;
        if ((bars[i-2].low ?? 0) > (bars[i].high ?? 0)) fvgBear++;
      }
      // liquidity sweep: last low below prev 20-low then close above
      const prevLow20 = Math.min(...lows.slice(-21, -1));
      const sweep = (bars[n-1].low ?? 0) < prevLow20 && (bars[n-1].close ?? 0) > prevLow20;
      return { metrics: { close, fvgBull, fvgBear, liquiditySweep: sweep ? 1 : 0 }, signal: sweep ? "Liquidity Sweep" : (fvgBull > fvgBear ? "Bullish FVG" : (fvgBear > fvgBull ? "Bearish FVG" : "Neutral")), score: sweep ? 80 : (fvgBull > fvgBear ? 65 : 45) };
    }
    case "wyckoff": {
      const hi = Math.max(...highs.slice(-40)); const lo = Math.min(...lows.slice(-40));
      const range = hi - lo;
      const pos = range ? (close - lo) / range : 0.5;
      const volAvg = vols.slice(-20).reduce((a,b)=>a+b,0)/20;
      const volRecent = vols.slice(-5).reduce((a,b)=>a+b,0)/5;
      const volContract = volRecent < volAvg * 0.8;
      const phase = pos < 0.3 ? "Accumulation" : (pos > 0.7 ? "Distribution" : (pos > 0.5 ? "Markup" : "Markdown"));
      const spring = pos < 0.15 && (bars[n-1].close ?? 0) > (bars[n-1].open ?? 0);
      return { metrics: { close, rangeHigh: hi, rangeLow: lo, position: Math.round(pos*100)/100, volContract: volContract?1:0, spring: spring?1:0, phase }, signal: spring ? "Spring" : phase, score: spring ? 80 : (phase === "Accumulation" ? 65 : (phase === "Markup" ? 70 : 45)) };
    }
    case "market-profile": {
      // POC via price bins
      const bins = new Map<number, number>();
      for (const b of bars.slice(-40)) {
        const mid = Math.round((((b.high ?? 0) + (b.low ?? 0)) / 2) / 0.5) * 0.5;
        bins.set(mid, (bins.get(mid) ?? 0) + (b.volume ?? 0));
      }
      let poc = close, maxV = 0;
      for (const [p, v] of bins) if (v > maxV) { maxV = v; poc = p; }
      const totalV = [...bins.values()].reduce((a,b)=>a+b,0);
      const vaTarget = totalV * 0.7;
      let vaV = 0; const sorted = [...bins.entries()].sort((a,b)=>b[1]-a[1]);
      const vaPrices: number[] = [];
      for (const [p, v] of sorted) { vaPrices.push(p); vaV += v; if (vaV >= vaTarget) break; }
      const vah = vaPrices.length ? Math.max(...vaPrices) : poc;
      const val = vaPrices.length ? Math.min(...vaPrices) : poc;
      return { metrics: { close, poc, vah, val }, signal: close > poc ? "Above POC" : "Below POC", score: close > poc ? 65 : 40 };
    }
    case "overview": {
      const bias = E20 && E50 && close > E20 && E20 > E50 ? "Bullish" : (E20 && E50 && close < E20 && E20 < E50 ? "Bearish" : "Neutral");
      return { metrics: { close, trend: bias, rsi14: R14 }, signal: bias, score: bias === "Bullish" ? 70 : (bias === "Bearish" ? 30 : 50) };
    }
    case "mtf-scanner": {
      // single tf bias here; MTF page aggregates multiple
      const bias = E20 && E50 && close > E20 && E20 > E50 ? "Bullish" : (E20 && E50 && close < E20 && E20 < E50 ? "Bearish" : "Neutral");
      return { metrics: { close, trend: bias, rsi14: R14 }, signal: bias, score: bias === "Bullish" ? 70 : (bias === "Bearish" ? 30 : 50) };
    }
    case "risk-trade-plan": {
      const sl = A14 ? close - A14 * 1.5 : close * 0.97;
      const t1 = close + (close - sl); const t2 = close + (close - sl) * 2;
      const risk = close - sl;
      const rr = risk ? (t1 - close) / risk : null;
      return { metrics: { close, stopLoss: Math.round(sl*100)/100, target1: Math.round(t1*100)/100, target2: Math.round(t2*100)/100, riskReward: rr ? Math.round(rr*100)/100 : null }, signal: "Plan Ready", score: 60 };
    }
    case "backtest-performance": {
      return { metrics: { close, rsi14: R14 }, signal: "N/A", score: 50 };
    }
    default:
      return empty;
  }
}