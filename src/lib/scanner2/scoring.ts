import type { Bar, IndicatorSnapshot, ScoreBreakdown, SetupDetection } from "./types";

export type ScoreInput = {
  bars: Bar[];
  ind: IndicatorSnapshot;
  setup: SetupDetection;
  turnover30dMedian: number;
  regime: "BULL" | "NEUTRAL" | "BEAR";
};

export function scoreSymbol(input: ScoreInput): ScoreBreakdown {
  const { bars, ind, setup, turnover30dMedian } = input;
  const last = bars[bars.length - 1];

  // Trend quality 0-20
  let trend = 0;
  if (last.c > ind.ema21) trend += 4;
  if (ind.ema21 > ind.sma50) trend += 4;
  if (ind.sma50 > ind.sma200) trend += 4;
  if (ind.sma50Slope10 > 0) trend += 4;
  if (ind.sma200Slope20 > 0) trend += 2;
  const overextendedPct = ind.sma50 > 0 ? ((last.c - ind.sma50) / ind.sma50) * 100 : 0;
  if (overextendedPct > 15) trend = Math.max(0, trend - 6);

  // Relative strength 0-20
  let rs = Math.round(ind.rsPercentile / 5); // 0-20
  if (ind.rsLineNewHigh60) rs = Math.min(20, rs + 4);

  // Setup quality 0-25 (scale detection quality)
  let setupScore = Math.min(25, setup.quality);
  if (!setup.detected) setupScore = Math.max(0, setupScore - 10);

  // Volume / accumulation 0-15
  let volume = 0;
  if (ind.volRatio >= 1.5) volume += 6;
  else if (ind.volRatio >= 1.2) volume += 4;
  else if (ind.volRatio >= 1.0) volume += 2;
  if (ind.upDownVolRatio5 >= 1.5) volume += 5;
  else if (ind.upDownVolRatio5 >= 1.0) volume += 3;
  if (ind.volRatio < 1) volume += 2; // dry-up in base
  volume = Math.min(15, volume);

  // Risk/Reward geometry 0-10
  let rr = 5;
  const stopDistPct = ind.atrPct * 2; // approx 2 ATR
  if (stopDistPct > 0 && stopDistPct <= 8) rr += 3;
  if (ind.distFrom52wHighPct <= 10) rr += 2; // room
  rr = Math.min(10, rr);

  // Liquidity 0-10
  let liquidity = Math.min(10, Math.round(turnover30dMedian / 100000));
  if (liquidity < 0) liquidity = 0;

  // Penalties
  let penalties = 0;
  if (overextendedPct > 15) penalties -= 8;
  if (ind.recentCircuitUp) penalties -= 4;
  if (ind.recentCircuitDown) penalties -= 6;
  if (ind.rsi14 > 80) penalties -= 5;
  if (ind.gapRisk) penalties -= 4;
  if (bars.length < 250) penalties -= 3;

  const total = Math.max(0, Math.min(100, trend + rs + setupScore + volume + rr + liquidity + penalties));
  return { trend, rs, setup: setupScore, volume, rr, liquidity, penalties, total };
}