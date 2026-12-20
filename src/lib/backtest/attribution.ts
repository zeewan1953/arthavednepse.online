/**
 * Loss-cause forensic engine.
 *
 * Computes performance metrics and confusion-matrix style classification for a set
 * of closed backtest trades. Pure functions: no database, no network, no state.
 *
 * Honesty note: the engines do not emit a calibrated win probability per signal, so
 * TN/FN cannot be measured (there is no labelled "no-trade" population). They are
 * reported as null with `confusionMatrixStatus = "PARTIAL_NO_PREDICTED_PROBABILITY"`.
 */
import { computeMaxDrawdown } from "./drawdown";

export type AttributionTrade = {
  symbol: string;
  signalTime: string;
  exitDate?: string;
  entryPrice: number;
  stopLoss: number;
  exitPrice: number;
  exitReason: string;
  quantity: number;
  grossPnl: number;
  fees: number;
  slippage: number;
  netPnl: number;
  durationBars: number;
  rMultiple?: number;
  maeR?: number;
  mfeR?: number;
  regime?: string;
  sector?: string;
  engineSource?: string;
  avgTurnover20?: number;
};

export type BucketMetrics = {
  key: string;
  n: number;
  wins: number;
  losses: number;
  winRate: number;
  avgWin: number;
  avgLoss: number;
  expectancy: number;
  expectancyR: number;
  profitFactor: number | null;
  netPnl: number;
  maxDrawdownPct: number;
  avgMaeR: number | null;
  avgMfeR: number | null;
  lowSample: boolean;
  flagged: string[];
};

export type AttributionReport = {
  overall: BucketMetrics & {
    grossProfit: number;
    grossLoss: number;
    recoveryFactor: number | null;
    feeDragPct: number;
    slippageDragPct: number;
    cgtDragPct: number;
    avgDurationBars: number;
  };
  confusionMatrix: {
    tp: number;
    fp: number;
    tn: number | null;
    fn: number | null;
    precision: number;
    recall: number | null;
    f1: number | null;
    status: string;
    note: string;
  };
  byEngine: BucketMetrics[];
  byRegime: BucketMetrics[];
  byLiquidity: BucketMetrics[];
  bySymbol: BucketMetrics[];
  bySector: BucketMetrics[];
  byExitReason: BucketMetrics[];
  topLossCauses: { cause: string; n: number; netPnl: number; shareOfLossPct: number }[];
  warnings: string[];
};

function r2(n: number, d = 2) { return Number(n.toFixed(d)); }

function liquidityTier(t: AttributionTrade): string {
  if (t.avgTurnover20 == null || !(t.avgTurnover20 > 0)) return "MISSING_TELEMETRY";
  if (t.avgTurnover20 < 1_000_000) return "LOW";
  if (t.avgTurnover20 <= 5_000_000) return "MID";
  return "HIGH";
}

export function bucketMetrics(key: string, trades: AttributionTrade[]): BucketMetrics {
  const n = trades.length;
  const winsArr = trades.filter((t) => t.netPnl > 0);
  const lossesArr = trades.filter((t) => t.netPnl < 0);
  const grossProfit = winsArr.reduce((s, t) => s + t.netPnl, 0);
  const grossLoss = Math.abs(lossesArr.reduce((s, t) => s + t.netPnl, 0));
  const rs = trades.filter((t) => typeof t.rMultiple === "number" && Number.isFinite(t.rMultiple)).map((t) => t.rMultiple as number);
  const equity: number[] = [];
  let eq = 100000;
  for (const t of trades) { eq += t.netPnl; equity.push(eq); }
  const dd = computeMaxDrawdown(equity);
  const maes = trades.filter((t) => typeof t.maeR === "number").map((t) => t.maeR as number);
  const mfes = trades.filter((t) => typeof t.mfeR === "number").map((t) => t.mfeR as number);
  const winRate = n ? (winsArr.length / n) * 100 : 0;
  const avgWin = winsArr.length ? grossProfit / winsArr.length : 0;
  const avgLoss = lossesArr.length ? grossLoss / lossesArr.length : 0;
  const expectancy = n ? trades.reduce((s, t) => s + t.netPnl, 0) / n : 0;
  const expectancyR = rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : 0;
  const flagged: string[] = [];
  if (n < 30) flagged.push("LOW_SAMPLE");
  return {
    key,
    n,
    wins: winsArr.length,
    losses: lossesArr.length,
    winRate: r2(winRate),
    avgWin: r2(avgWin),
    avgLoss: r2(avgLoss),
    expectancy: r2(expectancy),
    expectancyR: r2(expectancyR, 4),
    profitFactor: grossLoss > 0 ? r2(grossProfit / grossLoss) : (grossProfit > 0 ? null : 0),
    netPnl: r2(grossProfit - grossLoss),
    maxDrawdownPct: dd.maxDrawdownPct,
    avgMaeR: maes.length ? r2(maes.reduce((a, b) => a + b, 0) / maes.length, 3) : null,
    avgMfeR: mfes.length ? r2(mfes.reduce((a, b) => a + b, 0) / mfes.length, 3) : null,
    lowSample: n < 30,
    flagged,
  };
}

function groupBy(trades: AttributionTrade[], keyFn: (t: AttributionTrade) => string): BucketMetrics[] {
  const map = new Map<string, AttributionTrade[]>();
  for (const t of trades) {
    const k = keyFn(t);
    if (!map.has(k)) map.set(k, []);
    map.get(k)!.push(t);
  }
  return [...map.entries()]
    .map(([k, ts]) => bucketMetrics(k, ts))
    .sort((a, b) => b.n - a.n || a.key.localeCompare(b.key));
}

export function computeAttribution(trades: AttributionTrade[]): AttributionReport {
  const closed = trades.filter((t) => t.exitReason !== "OPEN");
  const overallBase = bucketMetrics("ALL", closed);
  const grossProfit = closed.filter((t) => t.netPnl > 0).reduce((s, t) => s + t.netPnl, 0);
  const grossLoss = Math.abs(closed.filter((t) => t.netPnl < 0).reduce((s, t) => s + t.netPnl, 0));
  const sumFees = closed.reduce((s, t) => s + (t.fees || 0), 0);
  const sumSlip = closed.reduce((s, t) => s + (t.slippage || 0), 0);
  const grossMagnitude = closed.reduce((s, t) => s + Math.abs(t.grossPnl || 0), 0) || 1;

  const warnings: string[] = [];
  if (closed.length < 30) warnings.push("LOW_SAMPLE: fewer than 30 closed trades");
  if (closed.some((t) => t.regime == null)) warnings.push("REGIME_TELEMETRY_PARTIAL: some trades have no regime tag");
  if (closed.some((t) => t.avgTurnover20 == null)) warnings.push("LIQUIDITY_TELEMETRY_PARTIAL: some trades have no turnover tag");
  if (closed.some((t) => t.sector == null || t.sector === "UNKNOWN" || t.sector === "MISSING_TELEMETRY")) warnings.push("SECTOR_TELEMETRY_PARTIAL: sector missing for some symbols");
  if (closed.some((t) => t.maeR == null)) warnings.push("MAE_MFE_PARTIAL: entries generated before MAE/MFE tracking");

  const byExitReason = groupBy(closed, (t) => t.exitReason);
  const byRegime = groupBy(closed, (t) => t.regime ?? "MISSING_TELEMETRY");

  // Loss causes: rank (exit reason + regime) cells by net rupee loss.
  const causeMap = new Map<string, { n: number; netPnl: number }>();
  for (const t of closed) {
    if (t.netPnl >= 0) continue;
    const cause = `${t.exitReason} @ ${t.regime ?? "MISSING_TELEMETRY"}`;
    const cur = causeMap.get(cause) ?? { n: 0, netPnl: 0 };
    cur.n += 1; cur.netPnl += t.netPnl;
    causeMap.set(cause, cur);
  }
  const totalLoss = Math.abs([...causeMap.values()].reduce((s, v) => s + v.netPnl, 0)) || 1;
  const topLossCauses = [...causeMap.entries()]
    .map(([cause, v]) => ({ cause, n: v.n, netPnl: r2(v.netPnl), shareOfLossPct: r2((Math.abs(v.netPnl) / totalLoss) * 100) }))
    .sort((a, b) => a.netPnl - b.netPnl)
    .slice(0, 5);

  return {
    overall: {
      ...overallBase,
      grossProfit: r2(grossProfit),
      grossLoss: r2(grossLoss),
      recoveryFactor: overallBase.maxDrawdownPct > 0 ? r2(Math.abs(overallBase.netPnl) / ((overallBase.maxDrawdownPct / 100) * 100000)) : null,
      feeDragPct: r2((sumFees / grossMagnitude) * 100),
      slippageDragPct: r2((sumSlip / grossMagnitude) * 100),
      cgtDragPct: r2(((closed.reduce((s, t) => s + ((t as any).cgt || 0), 0)) / grossMagnitude) * 100),
      avgDurationBars: closed.length ? r2(closed.reduce((s, t) => s + t.durationBars, 0) / closed.length) : 0,
    },
    confusionMatrix: {
      tp: overallBase.wins,
      fp: overallBase.losses,
      tn: null,
      fn: null,
      precision: overallBase.n ? r2((overallBase.wins / overallBase.n) * 100) : 0,
      recall: null,
      f1: null,
      status: "PARTIAL_NO_PREDICTED_PROBABILITY",
      note: "Signals do not emit a calibrated win probability, so no labelled no-trade population exists. TN/FN are not computable without inventing labels.",
    },
    byEngine: groupBy(closed, (t) => t.engineSource ?? "UNKNOWN"),
    byRegime,
    byLiquidity: groupBy(closed, (t) => liquidityTier(t)),
    bySymbol: groupBy(closed, (t) => t.symbol),
    bySector: groupBy(closed, (t) => t.sector ?? "UNKNOWN"),
    byExitReason,
    topLossCauses,
    warnings,
  };
}
