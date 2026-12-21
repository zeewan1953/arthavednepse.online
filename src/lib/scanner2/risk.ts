import type { ScanConfig } from "./types";

export type SizeInput = {
  equity: number;
  entry: number;
  stop: number;
  regime: "BULL" | "NEUTRAL" | "BEAR";
  avgDailyVolume: number;
  config: ScanConfig;
  sectorExposurePct: number; // current sector exposure %
  openRiskPct: number; // current total open risk %
  concurrentPositions: number;
};

export type SizeResult = {
  quantity: number;
  riskAmount: number;
  reason: string;
  allowed: boolean;
};

export function sizePosition(input: SizeInput): SizeResult {
  const { equity, entry, stop, regime, avgDailyVolume, config } = input;
  const riskPct = regime === "NEUTRAL" ? config.RISK_PCT_NEUTRAL : config.RISK_PCT;
  if (regime === "BEAR") return { quantity: 0, riskAmount: 0, reason: "bear_regime", allowed: false };
  const riskAmount = equity * (riskPct / 100);
  const riskPerShare = entry - stop;
  if (riskPerShare <= 0) return { quantity: 0, riskAmount: 0, reason: "invalid_stop", allowed: false };
  const stopDistPct = (riskPerShare / entry) * 100;
  if (stopDistPct < config.MIN_STOP_PCT) return { quantity: 0, riskAmount: 0, reason: "stop_too_tight", allowed: false };
  if (stopDistPct > config.MAX_STOP_PCT) return { quantity: 0, riskAmount: 0, reason: "stop_too_wide", allowed: false };
  let qty = Math.floor(riskAmount / riskPerShare);
  // lot rounding: NEPSE lot size 10? Use 10-share lots for stocks < ... ; default 10
  const lot = 10;
  qty = Math.floor(qty / lot) * lot;
  if (qty < lot) return { quantity: 0, riskAmount: 0, reason: "below_one_lot", allowed: false };
  // exposure caps
  const maxPosValue = equity * (config.MAX_POSITION_PCT / 100);
  if (qty * entry > maxPosValue) qty = Math.floor(maxPosValue / entry / lot) * lot;
  // liquidity cap: max 10% of avg daily volume
  const liqCap = Math.floor((avgDailyVolume * 0.1) / lot) * lot;
  if (liqCap > 0 && qty > liqCap) qty = liqCap;
  if (qty < lot) return { quantity: 0, riskAmount: 0, reason: "exposure_cap", allowed: false };
  // portfolio limits
  if (input.concurrentPositions >= config.MAX_POSITIONS) return { quantity: 0, riskAmount: 0, reason: "max_positions", allowed: false };
  if (input.sectorExposurePct >= config.MAX_SECTOR_EXPOSURE_PCT) return { quantity: 0, riskAmount: 0, reason: "sector_cap", allowed: false };
  if (input.openRiskPct >= config.MAX_OPEN_RISK_PCT) return { quantity: 0, riskAmount: 0, reason: "risk_cap", allowed: false };
  return { quantity: qty, riskAmount: riskAmount, reason: "ok", allowed: true };
}