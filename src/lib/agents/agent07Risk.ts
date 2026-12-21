import { makeEnvelope, type DataStatus } from "./envelope";

export interface RiskInput {
  equity: number;
  maxRiskPct: number;
  drawdownPct?: number;
  remainingDailyLossBudget: number;
  entryPrice: number;
  stopLoss: number;
  target1: number;
  maxPositionPct: number;
  direction: "LONG" | "SHORT";
  portfolioExposureExceeded: boolean;
  sectorCapExceeded: boolean;
  corrCapExceeded: boolean;
}

export interface RiskResult {
  approved: boolean;
  veto_reason: string | null;
  position_size: number;
  capital_required: number;
  stop_loss: number;
  targets: number[];
  rr_ratio: number;
  trailing_rule: string;
}

export function runRisk(i: RiskInput): RiskResult {
  if (![i.equity,i.maxRiskPct,i.remainingDailyLossBudget,i.entryPrice,i.stopLoss,i.target1,i.maxPositionPct,i.drawdownPct??0].every(Number.isFinite) || i.equity<=0 || i.entryPrice<=0 || i.maxRiskPct<=0 || i.maxRiskPct>1 || i.maxPositionPct<=0 || i.maxPositionPct>1 || i.remainingDailyLossBudget<=0 || i.stopLoss<=0 || i.target1<=0 || (i.direction==="LONG" ? i.target1<=i.entryPrice : i.target1>=i.entryPrice)) return veto("invalid_risk_input");
  const rUnit = i.direction === "LONG" ? i.entryPrice - i.stopLoss : i.stopLoss - i.entryPrice;
  if (rUnit <= 0) return veto("invalid_r_unit");
  let effectiveMaxRisk = i.maxRiskPct;
  if ((i.drawdownPct ?? 0) >= 15) effectiveMaxRisk = Math.min(effectiveMaxRisk, 0.005);
  const riskAmount = Math.min(i.equity * effectiveMaxRisk, i.remainingDailyLossBudget);
  const rawQty = Math.floor(riskAmount / rUnit);
  const capQty = Math.floor((i.equity * i.maxPositionPct) / i.entryPrice);
  const qty = Math.min(rawQty, capQty);
  const rr1 = Math.abs(i.target1 - i.entryPrice) / rUnit;
  if (qty < 1) return veto("qty_less_than_1", qty, rr1);
  if (i.portfolioExposureExceeded) return veto("portfolio_exposure_exceeded", qty, rr1);
  if (i.sectorCapExceeded) return veto("sector_cap_exceeded", qty, rr1);
  if (i.corrCapExceeded) return veto("corr_cap_exceeded", qty, rr1);
  if (rr1 < 2.0) return veto("rr_below_2", qty, rr1);
  return {
    approved: true,
    veto_reason: null,
    position_size: qty,
    capital_required: qty * i.entryPrice,
    stop_loss: i.stopLoss,
    targets: [i.target1],
    rr_ratio: rr1,
    trailing_rule: "trail_after_1to2_or_bos",
  };
}

function veto(reason: string, qty = 0, rr = 0): RiskResult {
  return { approved: false, veto_reason: reason, position_size: qty, capital_required: 0, stop_loss: 0, targets: [], rr_ratio: rr, trailing_rule: "none" };
}

export function envelope(runId: string, key: string, r: RiskResult, dataStatus: DataStatus) {
  return makeEnvelope("agent07", runId, key, dataStatus, r, 1, r.approved ? "OK" : "VETOED");
}