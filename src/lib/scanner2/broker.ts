import type { ScanConfig } from "./types";

export type FillResult = { filled: boolean; price: number; reason: string };

export function fillBuyStop(trigger: number, bar: { o: number; h: number; l: number; c: number; v: number }, cfg: ScanConfig, upperCircuitLocked = false): FillResult {
  if (upperCircuitLocked) return { filled: false, price: 0, reason: "upper_circuit_no_sellers" };
  if (bar.h < trigger) return { filled: false, price: 0, reason: "not_triggered" };
  const base = Math.max(trigger, bar.o);
  const slip = base * (cfg.SLIPPAGE_PCT / 100);
  const liqExtra = bar.v > 0 ? 0 : base * 0.001;
  return { filled: true, price: base + slip + liqExtra, reason: "filled" };
}

export function exitFillPrice(stop: number, bar: { o: number; h: number; l: number; c: number; v: number }, cfg: ScanConfig): { price: number; reason: string; blocked: boolean } {
  if (bar.v <= 0 && bar.l <= stop) {
    // circuit locked, no buyers
    return { price: 0, reason: "exit_blocked_circuit", blocked: true };
  }
  if (bar.o < stop) {
    // gap through stop: exit at open
    return { price: bar.o, reason: "gap_through_stop", blocked: false };
  }
  if (bar.l <= stop) {
    return { price: stop, reason: "stop_hit", blocked: false };
  }
  return { price: 0, reason: "no_exit", blocked: false };
}

export function feeOnValue(value: number, cfg: ScanConfig): number {
  return value * (cfg.FEE_PCT / 100);
}

export function realizedTax(profit: number, holdingDays: number): number {
  if (profit <= 0) return 0;
  const rate = holdingDays >= 365 ? 0.05 : 0.075; // placeholder CGT rates
  return profit * rate;
}