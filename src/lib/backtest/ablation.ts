/**
 * Single-variable ablation runner.
 *
 * The caller supplies the baseline run and one run per filter. Each variant must
 * use the same symbols, date range and capital. This module only compares results.
 */
import type { BacktestResult } from "./engine";
import { bucketMetrics, type AttributionTrade } from "./attribution";

export type AblationVariant = {
  id: string;
  label: string;
  description: string;
  result: BacktestResult;
};

export type AblationRow = {
  id: string;
  label: string;
  n: number;
  winRate: number;
  profitFactor: number | null;
  expectancy: number;
  expectancyR: number;
  maxDrawdownPct: number;
  netPnl: number;
  feeDrag: number;
  slippageDrag: number;
  deltaWinRate: number;
  deltaProfitFactor: number | null;
  deltaExpectancy: number;
  deltaMaxDrawdownPct: number;
  deltaNetPnl: number;
  lowSample: boolean;
  verdict: string;
};

function asTrades(r: BacktestResult): AttributionTrade[] {
  return r.trades.map((t) => ({
    ...t,
    signalTime: t.signalTime,
    exitDate: t.exitDate,
    durationBars: t.durationBars,
  })) as AttributionTrade[];
}

function grossMagnitude(r: BacktestResult) {
  return r.trades.reduce((s, t) => s + Math.abs(t.grossPnl ?? 0), 0) || 1;
}

export function runAblation(baseline: BacktestResult, variants: AblationVariant[]): AblationRow[] {
  const base = bucketMetrics("baseline", asTrades(baseline));
  const baseFees = baseline.trades.reduce((s, t) => s + (t.fees ?? 0), 0);
  const baseSlip = baseline.trades.reduce((s, t) => s + (t.slippage ?? 0), 0);

  const mk = (id: string, label: string, m: ReturnType<typeof bucketMetrics>, fees: number, slip: number, gross: number): AblationRow => {
    const dWin = Number((m.winRate - base.winRate).toFixed(2));
    const dPf = m.profitFactor != null && base.profitFactor != null ? Number((m.profitFactor - base.profitFactor).toFixed(2)) : null;
    const dExp = Number((m.expectancy - base.expectancy).toFixed(2));
    const dDd = Number((m.maxDrawdownPct - base.maxDrawdownPct).toFixed(2));
    const dNet = Number((m.netPnl - base.netPnl).toFixed(2));
    let verdict = "REJECT_NO_IMPROVEMENT";
    if (m.lowSample) verdict = "REJECT_LOW_SAMPLE";
    else if (dExp > 0 && dPf != null && dPf > 0 && dDd <= 0) verdict = "CANDIDATE";
    else if (dExp > 0 && dPf != null && dPf > 0) verdict = "MIXED";
    return {
      id, label, n: m.n, winRate: m.winRate, profitFactor: m.profitFactor, expectancy: m.expectancy,
      expectancyR: m.expectancyR, maxDrawdownPct: m.maxDrawdownPct, netPnl: m.netPnl,
      feeDrag: Number(((fees / gross) * 100).toFixed(2)),
      slippageDrag: Number(((slip / gross) * 100).toFixed(2)),
      deltaWinRate: dWin, deltaProfitFactor: dPf, deltaExpectancy: dExp, deltaMaxDrawdownPct: dDd, deltaNetPnl: dNet,
      lowSample: m.lowSample, verdict,
    };
  };

  const rows: AblationRow[] = [mk("baseline", "Baseline", base, baseFees, baseSlip, grossMagnitude(baseline))];
  rows[0].verdict = "BASELINE";
  for (const v of variants) {
    const m = bucketMetrics(v.id, asTrades(v.result));
    const fees = v.result.trades.reduce((s, t) => s + (t.fees ?? 0), 0);
    const slip = v.result.trades.reduce((s, t) => s + (t.slippage ?? 0), 0);
    rows.push(mk(v.id, v.label, m, fees, slip, grossMagnitude(v.result)));
  }
  return rows;
}

export type PromotionGate = {
  name: string;
  pass: boolean;
  actual: number | null;
  required: string;
};

export function promotionGates(m: ReturnType<typeof bucketMetrics>): PromotionGate[] {
  return [
    { name: "Profit factor > 1.25", pass: m.profitFactor != null ? m.profitFactor > 1.25 : m.n > 0 && m.winRate === 100, actual: m.profitFactor, required: "> 1.25" },
    { name: "Positive expectancy", pass: m.expectancy > 0, actual: m.expectancy, required: "> 0" },
    { name: "Max drawdown < 15%", pass: m.maxDrawdownPct < 15, actual: m.maxDrawdownPct, required: "< 15%" },
    { name: "Win rate > 50% or positive expectancy R", pass: m.winRate > 50 || m.expectancyR > 0, actual: m.winRate, required: "> 50% or R > 0" },
    { name: "Minimum 30 trades", pass: m.n >= 30, actual: m.n, required: ">= 30" },
  ];
}

export function canPromote(m: ReturnType<typeof bucketMetrics>): { promote: boolean; failed: string[] } {
  const gates = promotionGates(m);
  const failed = gates.filter((g) => !g.pass).map((g) => g.name);
  return { promote: failed.length === 0, failed };
}
