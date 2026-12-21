import { runHealing } from "./agent06Healing";
import { runRisk } from "./agent07Risk";
import { appendJournal } from "./agent09Journal";
import { runScanner } from "./agent01Scanner";
import { runLiveMonitor } from "./agent02LiveMonitor";
import { runNewsMacro } from "./agent03NewsMacro";
import { runTechnical } from "./agent04Technical";
import { runProbability } from "./agent05Probability";
import { runPaperExec } from "./agent08PaperExec";
import { runPerformance } from "./agent10Performance";
import { transition, type LifecycleState } from "./stateMachine";
import { makeKey } from "./idempotency";
import { checkpointSave, checkpointLoad } from "./persistence";

export interface RunContext {
  runId: string;
  symbols: string[];
  prices: Record<string, number>;
  equity: number;
  maxRiskPct: number;
  remainingDailyLossBudget: number;
  entryPrice: number;
  stopLoss: number;
  target1: number;
  maxPositionPct: number;
  direction: "LONG" | "SHORT";
  paperExecutor?: (symbol:string, action:string)=>Promise<{ok:boolean;orderId?:string;fillPrice?:number;slippage?:number;fees?:number}>;
  forceStale?: boolean;
  portfolioExposureExceeded?: boolean;
  sectorCapExceeded?: boolean;
  corrCapExceeded?: boolean;
}

export async function atharvRun(ctx: RunContext): Promise<{ state: LifecycleState; vetoed: boolean }> {
  const runKey = makeKey([ctx.runId]);
  // Restart recovery: if checkpoint exists, resume
  const ckpt = await checkpointLoad(ctx.runId, runKey);
  if (ckpt && ckpt.state === "MONITORING") {
    return { state: "MONITORING", vetoed: false };
  }

  let state: LifecycleState = "DISCOVERED";
  const now = new Date();
  const last = ctx.forceStale ? new Date(now.getTime() - 10 * 60 * 1000) : now;
  const healing = runHealing({ bars: ctx.forceStale ? 50 : 100, expectedBars: 100, lastTs: last.toISOString(), nowTs: now.toISOString() });
  // Strict stale gate
  if (healing.block_new_entries) {
    runLiveMonitor(ctx.symbols, ctx.prices);
    runRisk({ equity: ctx.equity, maxRiskPct: ctx.maxRiskPct, remainingDailyLossBudget: ctx.remainingDailyLossBudget, entryPrice: ctx.entryPrice, stopLoss: ctx.stopLoss, target1: ctx.target1, maxPositionPct: ctx.maxPositionPct, direction: ctx.direction, portfolioExposureExceeded: false, sectorCapExceeded: false, corrCapExceeded: false });
    await checkpointSave(ctx.runId, runKey, "REJECTED", { reason: "stale_data" });
    return { state: "REJECTED", vetoed: true };
  }
  state = transition(state, "SCREENED");
  const cands = runScanner(ctx.symbols, ctx.prices);
  void cands;
  state = transition(state, "ANALYZED");
  runTechnical(ctx.symbols[0] ?? "", []);
  runProbability(0, 0);
  runNewsMacro([]);
  runLiveMonitor(ctx.symbols, ctx.prices);
  state = transition(state, "CROSS_VALIDATED");
  const risk = runRisk({
    equity: ctx.equity, maxRiskPct: ctx.maxRiskPct, remainingDailyLossBudget: ctx.remainingDailyLossBudget,
    entryPrice: ctx.entryPrice, stopLoss: ctx.stopLoss, target1: ctx.target1, maxPositionPct: ctx.maxPositionPct,
    direction: ctx.direction,
    portfolioExposureExceeded: !!ctx.portfolioExposureExceeded,
    sectorCapExceeded: !!ctx.sectorCapExceeded,
    corrCapExceeded: !!ctx.corrCapExceeded,
  });
  state = transition(state, "RISK_CHECKED");
  if (!risk.approved) {
    await appendJournal({ lifecycle_state: "REJECTED", report_refs: [] });
    await checkpointSave(ctx.runId, runKey, "REJECTED", { reason: risk.veto_reason });
    return { state: "REJECTED", vetoed: true };
  }
  state = "APPROVED";
  const execution=await runPaperExec(ctx.runId,ctx.symbols[0]??"", "OPEN",ctx.paperExecutor);
  if(execution.action==="SKIP") {
    await checkpointSave(ctx.runId,runKey,"REJECTED",{reason:"paper_execution_unavailable"});
    return {state:"REJECTED",vetoed:true};
  }
  state = "MONITORING";
  await appendJournal({ lifecycle_state: "JOURNALED", report_refs: [] });
  await checkpointSave(ctx.runId, runKey, "MONITORING", {});
  runPerformance({ trade_count: 0 });
  return { state, vetoed: false };
}