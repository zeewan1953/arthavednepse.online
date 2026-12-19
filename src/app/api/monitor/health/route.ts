import { NextResponse } from "next/server";
import { execute } from "@/lib/db";
import { isDataFresh, getQuality, getLatestSnapshot, getStock, ensureAtharvData, getDataStatus } from "@/lib/atharv/interface";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  await ensureAtharvData();
  const lastRun = await execute("SELECT * FROM trade_monitor_run ORDER BY started_at DESC LIMIT 1");
  const lock = await execute("SELECT * FROM trade_monitor_lock WHERE lock_key='singleton'");
  const planCount = await execute("SELECT COUNT(*) c FROM paper_trade_plan");
  const eventCount = await execute("SELECT COUNT(*) c FROM trade_lifecycle_event");
  const plans = await execute("SELECT * FROM paper_trade_plan");

  // Symbol verification counts
  const { getLatestSnapshot } = await import("@/lib/atharv/interface");
  const snap2 = getLatestSnapshot();
  const stocks = snap2?.stocks ?? [];
  let verifiedSymbols = 0;
  let unavailableSymbols = 0;
  for (const p of plans.rows) {
    const sym = String(p.symbol);
    if (stocks.some((s) => s.symbol.toUpperCase() === sym.toUpperCase())) verifiedSymbols++;
    else unavailableSymbols++;
  }
  const totalStocks = stocks.length;

  // Plan validation
  let invalidPlans = 0;
  const validationIssues: string[] = [];
  for (const r of plans.rows) {
    const sym = String(r.symbol);
    const stock = getStock(sym);
    const entry = Number(r.entry_price);
    const sl = Number(r.stop_loss_current);
    const t1 = r.target1 == null ? null : Number(r.target1);
    const qty = Number(r.position_size);
    const risk = Number(r.risk_amount);
    if (!stock) { invalidPlans++; validationIssues.push(`${sym}: symbol/data unavailable`); }
    if (!Number.isFinite(entry) || entry <= 0) { invalidPlans++; validationIssues.push(`${sym}: invalid entry`); }
    if (!Number.isFinite(sl) || sl <= 0 || sl >= entry) { invalidPlans++; validationIssues.push(`${sym}: invalid stop loss`); }
    if (t1 == null || !Number.isFinite(t1) || t1 <= entry) { invalidPlans++; validationIssues.push(`${sym}: invalid target`); }
    if (!Number.isFinite(qty) || qty <= 0) { invalidPlans++; validationIssues.push(`${sym}: invalid quantity`); }
    if (!Number.isFinite(risk) || risk <= 0) { invalidPlans++; validationIssues.push(`${sym}: invalid risk`); }
  }

  const snap3 = getLatestSnapshot();
  const dataFresh = isDataFresh();
  const quality = getQuality();
  const lastRunRow = lastRun.rows[0] ?? null;

  // Derived health status
  let healthStatus = "HEALTHY";
  if (!dataFresh) healthStatus = "STALE DATA";
  else if (invalidPlans > 0) healthStatus = "PLAN VALIDATION FAILED";
  else if (lastRunRow && lastRunRow.status === "failed") healthStatus = "WORKER FAILED";
  else if (Number(planCount.rows[0]?.c ?? 0) === 0) healthStatus = "NO ACTIVE PLANS";
  else if (quality && quality.sourceReliability < 0.5) healthStatus = "PARTIAL FAILURE";

  return NextResponse.json({
    dataFresh,
    dataStatus: getDataStatus(),
    quality,
    lastRun: lastRunRow,
    lock: lock.rows[0] ?? null,
    planCount: Number(planCount.rows[0]?.c ?? 0),
    eventCount: Number(eventCount.rows[0]?.c ?? 0),
    totalStocks,
    verifiedSymbols,
    unavailableSymbols,
    checkedAt: Date.now(),
    atharvSnapshotTs: snap3?.generatedAt ?? null,
    planValidation: { total: plans.rows.length, invalid: invalidPlans, issues: validationIssues.slice(0, 20) },
    healthStatus,
  });
}
