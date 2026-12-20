import { describe, it, expect } from "vitest";
import { computeAttribution, bucketMetrics, type AttributionTrade } from "@/lib/backtest/attribution";
import { monteCarlo, evaluateWalkForward, splitByDate } from "@/lib/backtest/walkforward";
import { sweepStability, type SweepPoint } from "@/lib/backtest/param_sweep";
import { promotionGates, canPromote } from "@/lib/backtest/ablation";
import { attributeHistorical } from "@/lib/agents/agent10Performance";

function t(over: Partial<AttributionTrade>): AttributionTrade {
  return {
    symbol: "TEST", signalTime: "2025-01-01", entryPrice: 100, stopLoss: 95, exitPrice: 110,
    exitReason: "EXPIRED", quantity: 10, grossPnl: 100, fees: 10, slippage: 5, netPnl: 85,
    durationBars: 5, rMultiple: 1.7, maeR: -0.2, mfeR: 2.1, regime: "BULLISH_TREND",
    avgTurnover20: 2_000_000, engineSource: "combined", ...over,
  };
}

describe("attribution", () => {
  const trades: AttributionTrade[] = [
    ...Array.from({ length: 6 }, () => t({ netPnl: 100, grossPnl: 110, rMultiple: 2 })),
    ...Array.from({ length: 4 }, () => t({ netPnl: -50, grossPnl: -40, exitReason: "STOP_LOSS_HIT", rMultiple: -1 })),
  ];

  it("computes win rate, PF and expectancy from net P&L", () => {
    const m = bucketMetrics("x", trades);
    expect(m.n).toBe(10);
    expect(m.winRate).toBe(60);
    expect(m.profitFactor).toBe(3);
    expect(m.expectancy).toBe(40);
    expect(m.lowSample).toBe(true);
  });

  it("confusion matrix stays partial, never invents TN/FN", () => {
    const a = computeAttribution(trades);
    expect(a.confusionMatrix.tp).toBe(6);
    expect(a.confusionMatrix.fp).toBe(4);
    expect(a.confusionMatrix.tn).toBeNull();
    expect(a.confusionMatrix.fn).toBeNull();
    expect(a.confusionMatrix.status).toBe("PARTIAL_NO_PREDICTED_PROBABILITY");
  });

  it("ranks loss causes by net rupee loss", () => {
    const a = computeAttribution(trades);
    expect(a.topLossCauses[0].cause).toContain("STOP_LOSS_HIT");
    expect(a.topLossCauses[0].netPnl).toBe(-200);
  });

  it("flags missing telemetry instead of guessing", () => {
    const a = computeAttribution([t({ avgTurnover20: undefined }), t({})]);
    expect(a.byLiquidity.some((b) => b.key === "MISSING_TELEMETRY")).toBe(true);
    expect(a.warnings.some((w) => w.startsWith("LIQUIDITY_TELEMETRY_PARTIAL"))).toBe(true);
  });
});

describe("agent 10 historical attribution", () => {
  it("marks legacy missing fields as MISSING_TELEMETRY without imputing", () => {
    const rows = [0, 1].map(() => ({
      symbol: "NABIL", signal_time: "2025-01-02", entry_price: 500, stop_loss: 490,
      exit_price: 480, exit_reason: "STOP_LOSS_HIT", quantity: 10, gross_pnl: -200,
      fees: 100, slippage: 20, net_pnl: -320, duration_bars: 5,
    }));
    const { report, coverage } = attributeHistorical(rows);
    expect(report.byRegime[0].key).toBe("MISSING_TELEMETRY");
    expect(report.bySector[0].key).toBe("MISSING_TELEMETRY");
    expect(coverage.fields.find((f) => f.field === "regime")?.missingPct).toBe(100);
    expect(report.byExitReason[0].key).toBe("SL_HIT");
  });

  it("normalizes legacy exit names", () => {
    const { report } = attributeHistorical([{
      symbol: "X", signal_time: "2025-01-02", entry_price: 100, stop_loss: 95, exit_price: 100,
      exit_reason: "EXPIRED", quantity: 1, gross_pnl: 0, fees: 1, slippage: 0, net_pnl: -1, duration_bars: 20,
    }]);
    expect(report.byExitReason[0].key).toBe("TIME_STOP");
  });
});

describe("walk-forward", () => {
  it("splits trades by signal date inclusively", () => {
    const rows = [t({ signalTime: "2025-01-01" }), t({ signalTime: "2025-06-01" })];
    expect(splitByDate(rows, "2025-01-01", "2025-01-31")).toHaveLength(1);
  });

  it("flags overfit when OOS PF collapses", () => {
    const is = Array.from({ length: 20 }, () => t({ signalTime: "2025-02-01", netPnl: 100 }));
    const oos = Array.from({ length: 20 }, () => t({ signalTime: "2025-10-01", netPnl: -100 }));
    const rep = evaluateWalkForward([
      { label: "W", isStart: "2025-01-01", isEnd: "2025-03-01", oosStart: "2025-09-01", oosEnd: "2025-12-31" },
    ], [...is, ...oos]);
    expect(rep.anyOverfitRisk).toBe(true);
  });
});

describe("monte carlo", () => {
  it("is deterministic for a fixed seed and reports percentiles", () => {
    const trades = Array.from({ length: 40 }, (_, i) => t({ netPnl: i % 3 === 0 ? -500 : 200 }));
    const a = monteCarlo(trades, { iterations: 200, seed: 7 });
    const b = monteCarlo(trades, { iterations: 200, seed: 7 });
    expect(a).toEqual(b);
    expect(a.p95MaxDdPct).toBeGreaterThanOrEqual(a.p50MaxDdPct);
    expect(a.probRuinPct).toBeGreaterThanOrEqual(0);
  });

  it("returns zeroed stats for no trades", () => {
    expect(monteCarlo([], { iterations: 50 }).iterations).toBe(0);
  });
});

describe("param sweep", () => {
  const pts = (vals: number[], exp: number[]): SweepPoint[] =>
    vals.map((value, i) => ({ value, n: 40, winRate: 50, profitFactor: 1.2, expectancy: exp[i], maxDrawdownPct: 5 }));

  it("accepts a stable plateau", () => {
    const r = sweepStability("atrMult", pts([1.2, 1.35, 1.5, 1.65, 1.8], [50, 80, 100, 90, 60]));
    expect(r.stable).toBe(true);
    expect(r.plateau).toContain(1.5);
  });

  it("rejects a lone spike", () => {
    const r = sweepStability("atrMult", pts([1.2, 1.35, 1.5, 1.65, 1.8], [-50, -20, 500, -30, -60]));
    expect(r.stable).toBe(false);
  });

  it("requires three values", () => {
    const r = sweepStability("x", pts([1, 2], [10, 20]));
    expect(r.stable).toBe(false);
  });
});

describe("promotion gates", () => {
  it("rejects negative expectancy", () => {
    const m = bucketMetrics("x", [t({ netPnl: -10 }), t({ netPnl: -20 })]);
    const res = canPromote(m);
    expect(res.promote).toBe(false);
    expect(res.failed.length).toBeGreaterThan(0);
  });

  it("passes a strong configuration", () => {
    const strong = Array.from({ length: 40 }, () => t({ netPnl: 300, exitReason: "TARGET_3_HIT" }));
    const m = bucketMetrics("x", strong);
    expect(promotionGates(m).every((g) => g.pass)).toBe(true);
  });
});
