import { NextResponse } from "next/server";
import { execute } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const runs = await execute("SELECT * FROM backtest_run ORDER BY created_at DESC LIMIT 1");
  if (!runs.rows.length) return NextResponse.json({ suggestions: [], note: "No backtest data" });
  const runId = String(runs.rows[0].run_id);
  const trades = await execute("SELECT * FROM backtest_trade WHERE run_id = ?", [runId]);
  const metrics = JSON.parse(String(runs.rows[0].metrics_json || "{}"));
  const suggestions: { problem: string; evidence: string; suggestion: string }[] = [];
  if (metrics.winRate < 40) {
    suggestions.push({ problem: "Low win rate", evidence: `Win rate ${metrics.winRate}%`, suggestion: "Review entry timing and volume confirmation threshold." });
  }
  if (metrics.profitFactor != null && metrics.profitFactor < 1) {
    suggestions.push({ problem: "Profit factor below 1", evidence: `PF ${metrics.profitFactor}`, suggestion: "Strategy loses more than it gains; reconsider stop loss placement." });
  }
  if (metrics.maxDrawdownPct > 20) {
    suggestions.push({ problem: "High drawdown", evidence: `Max DD ${metrics.maxDrawdownPct}%`, suggestion: "Reduce position size or add regime filter." });
  }
  const ambiguous = trades.rows.filter((t: any) => Number(t.ambiguous) === 1).length;
  if (ambiguous > 0) {
    suggestions.push({ problem: "Ambiguous candles", evidence: `${ambiguous} trades had same-candle SL+target`, suggestion: "Use intraday data or mark as ambiguous (already done)." });
  }
  const failedBreakouts = trades.rows.filter((t: any) => String(t.exit_reason) === "STOP_LOSS_HIT").length;
  if (failedBreakouts > trades.rows.length * 0.5) {
    suggestions.push({ problem: "Frequent stop loss hits", evidence: `${failedBreakouts} of ${trades.rows.length}`, suggestion: "Stop loss may be too tight; test wider SL." });
  }
  if (suggestions.length === 0) {
    suggestions.push({ problem: "None detected", evidence: "Metrics within acceptable range", suggestion: "Continue monitoring out-of-sample." });
  }
  return NextResponse.json({ runId, suggestions, metrics });
}
