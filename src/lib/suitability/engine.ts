// Trade suitability scoring. Pure functions, no DB, no live calls.
// It answers two questions: "Is this setup suitable in NEPSE?" and
// "What makes a good trade here?" The output is a 0-100 score plus reasons.

export type SuitabilityFeatures = {
  regime: string;
  trendUp: boolean;
  adx: number;
  avgTurnover20: number;
  volumeRatio: number;
  atrPct: number; // ATR / price
  smcScore: number; // 0-100
  fvgNear: boolean;
  atrCompression: boolean;
  volumeTaper: boolean;
  sectorBreadthPct: number; // 0-100
  brokerNet5: number | null; // null = data missing
};

export type SuitabilityGrade = "A" | "B" | "C" | "D";

export type Suitability = {
  score: number; // 0-100
  grade: SuitabilityGrade;
  suitable: boolean;
  reasons: string[];
  warnings: string[];
};

const LIQ_FLOOR = 1_000_000;

export function assessSuitability(f: SuitabilityFeatures): Suitability {
  let score = 0;
  const reasons: string[] = [];
  const warnings: string[] = [];

  const regimeOk = f.regime === "BULLISH_TREND" || f.regime === "BREAKOUT_TRANSITION";
  if (regimeOk) { score += 20; reasons.push("Regime supports long entries."); }
  else warnings.push("Regime is not bullish or breakout.");

  if (f.trendUp) { score += 15; reasons.push("Price is above a rising SMA50."); }
  else warnings.push("Trend is not aligned.");

  if (f.adx >= 25) { score += 15; reasons.push("ADX >= 25 shows trend strength."); }
  else if (f.adx >= 20) { score += 10; reasons.push("ADX >= 20 is acceptable."); }
  else warnings.push("ADX is below 20; trend is weak.");

  if (f.avgTurnover20 >= LIQ_FLOOR) {
    score += 10;
    reasons.push("20-bar turnover is above the NPR 1,000,000 floor.");
    if (f.avgTurnover20 >= 5 * LIQ_FLOOR) { score += 5; reasons.push("Turnover is deep (5x floor)."); }
  } else warnings.push("Turnover is below the liquidity floor.");

  if (f.volumeRatio >= 2) { score += 10; reasons.push("Volume is 2x or more of average."); }
  else if (f.volumeRatio >= 1.5) { score += 5; reasons.push("Volume is 1.5x average."); }
  else warnings.push("Volume is not above 1.5x average.");

  if (f.smcScore >= 82) { score += 15; reasons.push("SMC score >= 82 (full gate)."); }
  else if (f.smcScore >= 75) { score += 10; reasons.push("SMC score >= 75 (base gate)."); }
  else if (f.smcScore < 60) { score -= 10; warnings.push("SMC score is below 60; setup is noisy."); }

  if (f.fvgNear) { score += 5; reasons.push("Price is near a fresh FVG."); }
  else warnings.push("No fresh FVG nearby.");

  if (f.atrCompression) { score += 5; reasons.push("ATR is compressing."); }
  else warnings.push("No ATR compression.");

  if (f.volumeTaper) { score += 5; reasons.push("Volume is tapering into the zone."); }
  else warnings.push("Volume is not tapering.");

  if (f.sectorBreadthPct >= 60) { score += 10; reasons.push("Sector breadth is above 60%."); }
  else if (f.sectorBreadthPct < 40) { score -= 10; warnings.push("Sector breadth is below 40%."); }

  if (f.brokerNet5 == null) warnings.push("Broker net accumulation is missing.");
  else if (f.brokerNet5 > 0) { score += 10; reasons.push("Brokers show net accumulation over 5 days."); }
  else warnings.push("Brokers show net distribution over 5 days.");

  // Very wide or very tight ATR is a warning, not a hard reject.
  if (f.atrPct > 0.08) warnings.push("ATR is very wide (>8% of price).");
  if (f.atrPct > 0 && f.atrPct < 0.01) warnings.push("ATR is very tight (<1% of price).");

  score = Math.max(0, Math.min(100, Math.round(score)));
  const grade: SuitabilityGrade = score >= 80 ? "A" : score >= 65 ? "B" : score >= 50 ? "C" : "D";
  const suitable = regimeOk && f.avgTurnover20 >= LIQ_FLOOR && score >= 65;

  return { score, grade, suitable, reasons, warnings };
}

export function describeGoodTrade(): string[] {
  return [
    "Regime is BULLISH_TREND or BREAKOUT_TRANSITION.",
    "Price is above a rising SMA50 and ADX is 20 or more.",
    "20-bar turnover is above NPR 1,000,000.",
    "Entry-bar volume is at least 1.5x the 20-bar average.",
    "SMC score is 75 or more (82 in a drawdown).",
    "Price is within 0.5%-1.5% of a fresh FVG or order block.",
    "ATR is compressing and volume tapers by more than 15%.",
    "Sector breadth is above 60%.",
    "Broker net accumulation is positive over 5 days.",
  ];
}
