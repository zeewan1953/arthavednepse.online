export type PositionInput = {
  availableCapital: number;
  riskPercent: number;       // e.g. 1 = 1%
  entryPrice: number;
  stopLoss: number;
  atr?: number;
  volatilityFactor?: number;  // multiplier (default 1)
  transactionCostPct?: number; // e.g. 0.004
};

export type PositionResult = {
  riskPerShare: number;
  maxRiskAmount: number;
  positionSize: number;      // shares
  estimatedCost: number;     // transaction cost
  adjustedForVolatility: boolean;
  notes: string[];
};

import { VOLATILITY_CONFIG } from "./volatility";

export function computePositionSize(input: PositionInput): PositionResult {
  const notes: string[] = [];
  const riskPerShare = Math.abs(input.entryPrice - input.stopLoss);
  if (riskPerShare <= 0) {
    return { riskPerShare: 0, maxRiskAmount: 0, positionSize: 0, estimatedCost: 0, adjustedForVolatility: false, notes: ["invalid risk per share (entry == stop loss)"] };
  }
  const maxRiskAmount = (input.availableCapital * input.riskPercent) / 100;
  let positionSize = Math.floor(maxRiskAmount / riskPerShare);
  // volatility adjustment
  let adjusted = false;
  if (input.atr && input.atr > 0) {
    const atrPct = (input.atr / input.entryPrice) * 100;
    if (atrPct > VOLATILITY_CONFIG.highVolThresholdPct) {
      positionSize = Math.floor(positionSize * 0.7);
      adjusted = true;
      notes.push("high volatility: size reduced 30%");
    } else if (atrPct < VOLATILITY_CONFIG.lowVolThresholdPct) {
      positionSize = Math.floor(positionSize * 1.1);
      adjusted = true;
      notes.push("low volatility: size increased 10%");
    }
  }
  if (input.volatilityFactor && input.volatilityFactor !== 1) {
    positionSize = Math.floor(positionSize * input.volatilityFactor);
    adjusted = true;
  }
  if (positionSize < 0) positionSize = 0;
  const estimatedCost = positionSize * input.entryPrice * (input.transactionCostPct ?? 0.004);
  if (positionSize * input.entryPrice + estimatedCost > input.availableCapital) {
    // scale down to fit capital
    const affordable = Math.floor((input.availableCapital - estimatedCost) / input.entryPrice);
    if (affordable >= 0) positionSize = Math.min(positionSize, affordable);
    notes.push("scaled to available capital");
  }
  return { riskPerShare: Number(riskPerShare.toFixed(4)), maxRiskAmount: Number(maxRiskAmount.toFixed(2)), positionSize, estimatedCost: Number(estimatedCost.toFixed(2)), adjustedForVolatility: adjusted, notes };
}
