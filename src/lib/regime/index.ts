import type { OhlcvCandle } from "@/lib/db";
import { VOLATILITY_CONFIG } from "@/lib/risk/volatility";

export type Regime = "BULLISH_TREND" | "BEARISH_TREND" | "SIDEWAYS" | "HIGH_VOLATILITY" | "LOW_VOLATILITY" | "BREAKOUT_TRANSITION";

export type RegimeResult = {
  symbol: string;
  regime: Regime;
  strategy: string;
  atr: number;
  bbWidth: number;
  volumeTrend: string;
  computedAt: number;
};

function sma(arr: number[], n: number) {
  const slice = arr.slice(-n);
  return slice.reduce((a, b) => a + b, 0) / slice.length;
}
function stdev(arr: number[], n: number) {
  const slice = arr.slice(-n);
  const m = sma(slice, n);
  const v = slice.reduce((a, b) => a + (b - m) ** 2, 0) / slice.length;
  return Math.sqrt(v);
}

export function classifyRegime(symbol: string, candles: OhlcvCandle[]): RegimeResult {
  const closes = candles.map((c) => c.close);
  const highs = candles.map((c) => c.high);
  const lows = candles.map((c) => c.low);
  const volumes = candles.map((c) => c.volume);
  const n = Math.min(20, candles.length);
  // ATR
  const trs: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const tr = Math.max(highs[i] - lows[i], Math.abs(highs[i] - closes[i - 1]), Math.abs(lows[i] - closes[i - 1]));
    trs.push(tr);
  }
  const atr = trs.length ? sma(trs, Math.min(VOLATILITY_CONFIG.atrWindow, trs.length)) : 0;
  const lastClose = closes[closes.length - 1];
  const atrPct = lastClose ? (atr / lastClose) * 100 : 0;
  // Bollinger
  const bbMid = sma(closes, n);
  const bbStd = stdev(closes, n);
  const bbUpper = bbMid + 2 * bbStd;
  const bbLower = bbMid - 2 * bbStd;
  const bbWidth = bbMid ? ((bbUpper - bbLower) / bbMid) * 100 : 0;
  // volume trend
  const recentVol = sma(volumes, Math.min(5, volumes.length));
  const olderVol = volumes.length > 10 ? sma(volumes.slice(0, -5), Math.min(5, volumes.length - 5)) : recentVol;
  const volTrend = recentVol > olderVol * 1.2 ? "increasing" : recentVol < olderVol * 0.8 ? "decreasing" : "flat";
  // trend via SMA slope
  const sma20 = sma(closes, Math.min(20, closes.length));
  const sma5 = sma(closes, Math.min(5, closes.length));
  const trendUp = sma5 > sma20 * 1.005;
  const trendDown = sma5 < sma20 * 0.995;

  let regime: Regime = "SIDEWAYS";
  if (atrPct > VOLATILITY_CONFIG.highVolThresholdPct) regime = "HIGH_VOLATILITY";
  else if (atrPct < VOLATILITY_CONFIG.lowVolThresholdPct) regime = "LOW_VOLATILITY";
  else if (trendUp) regime = "BULLISH_TREND";
  else if (trendDown) regime = "BEARISH_TREND";
  else if (bbWidth > 4) regime = "BREAKOUT_TRANSITION";
  else regime = "SIDEWAYS";

  const strategy =
    regime === "BULLISH_TREND" ? "Trend-following longs" :
    regime === "BEARISH_TREND" ? "Trend-following shorts / avoid longs" :
    regime === "HIGH_VOLATILITY" ? "Reduce size, widen stops" :
    regime === "LOW_VOLATILITY" ? "Range trading" :
    regime === "BREAKOUT_TRANSITION" ? "Breakout watch" : "No trade / wait";

  return {
    symbol, regime, strategy,
    atr: Number(atr.toFixed(4)),
    bbWidth: Number(bbWidth.toFixed(4)),
    volumeTrend: volTrend,
    computedAt: Date.now(),
  };
}
