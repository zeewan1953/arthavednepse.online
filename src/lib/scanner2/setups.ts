import type { Bar, IndicatorSnapshot, SetupDetection, SetupName } from "./types";

export function detectBaseBreakout(bars: Bar[], ind: IndicatorSnapshot): SetupDetection {
  const reasons: string[] = [];
  let q = 0;
  const last = bars[bars.length - 1];
  const atr = ind.atr14;
  const trendOk = last.c > ind.sma50 && ind.sma50 > ind.sma200 && ind.sma50Slope10 > 0;
  if (trendOk) { q += 8; reasons.push("uptrend"); } else reasons.push("no_uptrend");
  const baseOk = ind.baseLength >= 15 && ind.baseLength <= 60 && ind.baseDepthPct <= 25;
  if (baseOk) { q += 6; reasons.push("base_ok"); } else reasons.push("base_bad");
  const nearHigh = ind.distFrom52wHighPct <= 5;
  if (nearHigh) { q += 3; reasons.push("near_high"); }
  if (ind.resistanceTouches >= 2) { q += 4; reasons.push("resistance_tested"); }
  if (ind.tightness <= 1.5) { q += 4; reasons.push("tight"); }
  const detected = trendOk && baseOk && ind.resistanceTouches >= 2;
  const triggerPrice = detected ? ind.high20 + 0.3 * atr : 0; // base high proxy
  const invalidationPrice = detected ? ind.low20 : 0;
  return { name: "BASE_BREAKOUT", detected, triggerPrice, invalidationPrice, quality: q, reasons };
}

export function detectTrendPullback(bars: Bar[], ind: IndicatorSnapshot, rsPercentile: number): SetupDetection {
  const reasons: string[] = [];
  let q = 0;
  const last = bars[bars.length - 1];
  const atr = ind.atr14;
  const trendOk = last.c > ind.sma50 && ind.sma50 > ind.sma200;
  if (trendOk) { q += 8; reasons.push("trend"); }
  const rsOk = rsPercentile >= 70;
  if (rsOk) { q += 6; reasons.push("rs_high"); }
  const nearEma21 = Math.abs(last.c - ind.ema21) <= atr;
  const nearSma50 = Math.abs(last.c - ind.sma50) <= atr;
  const pullbackZone = nearEma21 || nearSma50;
  if (pullbackZone) { q += 5; reasons.push("pullback_zone"); }
  const rsiOk = ind.rsi14 >= 40 && ind.rsi14 <= 55;
  if (rsiOk) { q += 3; reasons.push("rsi_ok"); }
  const volDry = ind.volRatio < 1;
  if (volDry) { q += 3; reasons.push("vol_dry"); }
  const detected = trendOk && rsOk && pullbackZone && rsiOk;
  const triggerPrice = detected ? Math.max(bars[bars.length - 2]?.h ?? last.h, ind.ema10) : 0;
  const invalidationPrice = detected ? Math.min(ind.low20, ind.sma50 - 0.5 * atr) : 0;
  return { name: "TREND_PULLBACK", detected, triggerPrice, invalidationPrice, quality: q, reasons };
}

export function detectVCP(bars: Bar[], ind: IndicatorSnapshot): SetupDetection {
  const reasons: string[] = [];
  let q = 0;
  const last = bars[bars.length - 1];
  const atr = ind.atr14;
  const contraction = ind.atrRatio10_50 < 0.7;
  if (contraction) { q += 8; reasons.push("contraction"); }
  const lowBw = ind.bbBandwidthPct < 20;
  if (lowBw) { q += 5; reasons.push("low_bandwidth"); }
  const nearHigh = ind.distFrom52wHighPct <= 5;
  if (nearHigh) { q += 5; reasons.push("near_high"); }
  const noRecentCircuit = !ind.recentCircuitUp;
  if (noRecentCircuit) { q += 2; reasons.push("no_circuit"); }
  const detected = contraction && lowBw && nearHigh;
  const triggerPrice = detected ? ind.high20 + 0.3 * atr : 0;
  const invalidationPrice = detected ? ind.low20 : 0;
  return { name: "VCP_NR7", detected, triggerPrice, invalidationPrice, quality: q, reasons };
}

export function detectSetups(bars: Bar[], ind: IndicatorSnapshot): { primary: SetupName | null; detections: SetupDetection[] } {
  const dets = [detectBaseBreakout(bars, ind), detectTrendPullback(bars, ind, ind.rsPercentile), detectVCP(bars, ind)];
  const detected = dets.filter((d) => d.detected);
  if (detected.length === 0) return { primary: null, detections: dets };
  // pick highest quality
  detected.sort((a, b) => b.quality - a.quality);
  return { primary: detected[0].name, detections: dets };
}