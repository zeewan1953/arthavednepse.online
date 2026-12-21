import { execute } from "@/lib/db";

export type RiskDashboard = {
  totalCapital: number;
  availableCapital: number;
  openPositions: number;
  portfolioExposure: number;
  realizedPnl: number;
  unrealizedPnl: number;
  dailyRisk: number;
  maxDrawdown: number;
  activeStopLosses: number;
  activeTargets: number;
  computedAt: number;
};

export async function getRiskDashboard(): Promise<RiskDashboard> {
  let totalCapital = 0;
  let availableCapital = 0;
  let openPositions = 0;
  let realizedPnl = 0;
  let unrealizedPnl = 0;

  try {
    const acc = await execute("SELECT cash_balance, starting_balance FROM paper_trading_account LIMIT 1");
    if (acc.rows.length) {
      availableCapital = Number(acc.rows[0].cash_balance ?? 0);
      totalCapital = Number(acc.rows[0].starting_balance ?? 0);
    }
  } catch { /* ignore */ }

  try {
    const h = await execute("SELECT COUNT(*) c FROM paper_holding");
    openPositions = Number(h.rows[0]?.c ?? 0);
  } catch { /* ignore */ }

  try {
    const t = await execute("SELECT COALESCE(SUM(realized_pnl),0) s FROM paper_trade_history");
    realizedPnl = Number(t.rows[0]?.s ?? 0);
  } catch { /* ignore */ }

  // exposure = total capital - available
  const portfolioExposure = Math.max(0, totalCapital - availableCapital);
  // drawdown proxy: if available < total, drawdown = (total-available)/total
  const maxDrawdown = totalCapital > 0 ? ((totalCapital - availableCapital) / totalCapital) * 100 : 0;

  return {
    totalCapital: Number(totalCapital.toFixed(2)),
    availableCapital: Number(availableCapital.toFixed(2)),
    openPositions,
    portfolioExposure: Number(portfolioExposure.toFixed(2)),
    realizedPnl: Number(realizedPnl.toFixed(2)),
    unrealizedPnl: Number(unrealizedPnl.toFixed(2)),
    dailyRisk: 0,
    maxDrawdown: Number(maxDrawdown.toFixed(2)),
    activeStopLosses: 0,
    activeTargets: 0,
    computedAt: Date.now(),
  };
}
