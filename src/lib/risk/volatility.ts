// Shared volatility configuration for regime classification and position sizing.
// Kept the regime classifier's thresholds (high > 3.0%, low < 0.8%) because
// regime labels are the source of market regime and position sizing should
// follow the same definition.
export const VOLATILITY_CONFIG = {
  atrWindow: 14,
  highVolThresholdPct: 3.0,
  lowVolThresholdPct: 0.8,
};

export type VolatilityBand = "high" | "low" | "normal";

export function classifyVolatility(atrPct: number): VolatilityBand {
  if (atrPct > VOLATILITY_CONFIG.highVolThresholdPct) return "high";
  if (atrPct < VOLATILITY_CONFIG.lowVolThresholdPct) return "low";
  return "normal";
}
