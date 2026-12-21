import type { OhlcvCandle } from "@/lib/db";
import type { VenusFeature } from "./types";

function swingHighs(candles: OhlcvCandle[], left = 2, right = 2): number[] {
  const out: number[] = [];
  for (let i = left; i < candles.length - right; i++) {
    const h = candles[i].high;
    let isHigh = true;
    for (let j = i - left; j <= i + right; j++) {
      if (j === i) continue;
      if (candles[j].high >= h) { isHigh = false; break; }
    }
    if (isHigh) out.push(h);
  }
  return out;
}
function swingLows(candles: OhlcvCandle[], left = 2, right = 2): number[] {
  const out: number[] = [];
  for (let i = left; i < candles.length - right; i++) {
    const l = candles[i].low;
    let isLow = true;
    for (let j = i - left; j <= i + right; j++) {
      if (j === i) continue;
      if (candles[j].low <= l) { isLow = false; break; }
    }
    if (isLow) out.push(l);
  }
  return out;
}

export function analyzeVenus(symbol: string, candles: OhlcvCandle[], timeframe = "1D"): VenusFeature[] {
  const features: VenusFeature[] = [];
  if (!candles || candles.length < 5) {
    const names = ["BOS","CHoCH","MSS","Order Block","Fair Value Gap (FVG)","Buy-side Liquidity","Sell-side Liquidity","Equal Highs","Equal Lows","Liquidity Sweep","Premium / Discount","Swing High / Swing Low"];
    for (const n of names) features.push({ name: n, status: "NO_DATA", detail: "insufficient candles" });
    return features;
  }
  const sh = swingHighs(candles);
  const sl = swingLows(candles);
  const last = candles[candles.length - 1];
  const price = last.close;

  // Swing High / Swing Low
  features.push({
    name: "Swing High / Swing Low",
    status: sh.length && sl.length ? "DETECTED" : "UNAVAILABLE",
    detail: `swings: ${sh.length} highs, ${sl.length} lows`,
    values: { lastSwingHigh: sh[sh.length - 1] ?? 0, lastSwingLow: sl[sl.length - 1] ?? 0 },
  });

  // BOS: last close breaks prior swing high/low
  const lastSH = sh.length ? sh[sh.length - 1] : null;
  const lastSL = sl.length ? sl[sl.length - 1] : null;
  const bosBull = lastSH != null && price > lastSH;
  const bosBear = lastSL != null && price < lastSL;
  features.push({
    name: "BOS",
    status: bosBull || bosBear ? "DETECTED" : "UNAVAILABLE",
    detail: bosBull ? "bullish BOS" : bosBear ? "bearish BOS" : "no BOS",
  });

  // CHoCH: structure change — break opposite swing
  const prevSH = sh.length > 1 ? sh[sh.length - 2] : null;
  const prevSL = sl.length > 1 ? sl[sl.length - 2] : null;
  const chochBull = prevSH != null && price > prevSH && (lastSL != null && last.low < lastSL);
  const chochBear = prevSL != null && price < prevSL && (lastSH != null && last.high > lastSH);
  features.push({
    name: "CHoCH",
    status: chochBull || chochBear ? "DETECTED" : "UNAVAILABLE",
    detail: chochBull ? "bullish CHoCH" : chochBear ? "bearish CHoCH" : "no CHoCH",
  });

  // MSS: market structure shift — sequence of HH/HL or LH/LL broken
  features.push({
    name: "MSS",
    status: bosBull || bosBear ? "DETECTED" : "UNAVAILABLE",
    detail: bosBull ? "bullish structure shift" : bosBear ? "bearish structure shift" : "no structure shift",
  });

  // Order Blocks: last down candle before up move / up candle before down move
  const obBull = candles.length >= 3 && candles[candles.length - 2].close < candles[candles.length - 2].open && price > candles[candles.length - 2].high;
  const obBear = candles.length >= 3 && candles[candles.length - 2].close > candles[candles.length - 2].open && price < candles[candles.length - 2].low;
  features.push({
    name: "Order Block",
    status: obBull || obBear ? "DETECTED" : "UNAVAILABLE",
    detail: obBull ? "bullish OB" : obBear ? "bearish OB" : "no OB",
  });

  // FVG: gap between candle i-2 high and candle i low (bullish) etc.
  let fvg = false;
  for (let i = 2; i < candles.length; i++) {
    if (candles[i].low > candles[i - 2].high) { fvg = true; break; }
    if (candles[i].high < candles[i - 2].low) { fvg = true; break; }
  }
  features.push({
    name: "Fair Value Gap (FVG)",
    status: fvg ? "DETECTED" : "UNAVAILABLE",
    detail: fvg ? "FVG present" : "no FVG",
  });

  // Buy-side / Sell-side liquidity: equal highs/lows
  const eqHighs = sh.filter((h, i) => sh.slice(i + 1).some((x) => Math.abs(x - h) / h < 0.002));
  const eqLows = sl.filter((l, i) => sl.slice(i + 1).some((x) => Math.abs(x - l) / l < 0.002));
  features.push({
    name: "Equal Highs",
    status: eqHighs.length ? "DETECTED" : "UNAVAILABLE",
    detail: `eq highs ${eqHighs.length}`,
  });
  features.push({
    name: "Equal Lows",
    status: eqLows.length ? "DETECTED" : "UNAVAILABLE",
    detail: `eq lows ${eqLows.length}`,
  });
  features.push({
    name: "Buy-side Liquidity",
    status: eqHighs.length ? "DETECTED" : "UNAVAILABLE",
    detail: "liquidity above equal highs",
  });
  features.push({
    name: "Sell-side Liquidity",
    status: eqLows.length ? "DETECTED" : "UNAVAILABLE",
    detail: "liquidity below equal lows",
  });

  // Liquidity Sweeps: wick beyond swing then close back
  const sweepHigh = last.high > (lastSH ?? 0) && price < (lastSH ?? Infinity);
  const sweepLow = last.low < (lastSL ?? Infinity) && price > (lastSL ?? -Infinity);
  features.push({
    name: "Liquidity Sweep",
    status: sweepHigh || sweepLow ? "DETECTED" : "UNAVAILABLE",
    detail: sweepHigh ? "swept high" : sweepLow ? "swept low" : "no sweep",
  });

  // Premium / Discount zones based on range
  const rangeHigh = Math.max(...candles.map((c) => c.high));
  const rangeLow = Math.min(...candles.map((c) => c.low));
  const mid = (rangeHigh + rangeLow) / 2;
  const zone = price > mid ? "premium" : "discount";
  features.push({
    name: "Premium / Discount",
    status: "DETECTED",
    detail: `${zone} (mid ${mid.toFixed(2)})`,
    values: { rangeHigh, rangeLow, mid },
  });

  return features;
}
