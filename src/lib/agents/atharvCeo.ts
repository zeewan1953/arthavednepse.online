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
import { makeKey, alreadyProcessed, markProcessed } from "./idempotency";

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
}

export async function atharvRun(ctx: RunContext): Promise<{ state: LifecycleState; vetoed: boolean }> {
  let state: LifecycleState = "DISCOVERED";
  // Healing
  const healing = runHealing({ bars: 100, expectedBars: 100, lastTs: new Date().toISOString(), nowTs: new Date().toISOString() });
  if (healing.block_new_entries) {
    // still monitor + risk on open positions; halt new entries
    runLiveMonitor(ctx.symbols, ctx.prices);
    return { state: "REJECTED", vetoed: true };
  }
  state = transition(state, "SCREENED");
  // Scanner
  const cands = runScanner(ctx.symbols, ctx.prices);
  state = transition(state, "ANALYZED");
  // Technical (wraps existing Mercury+Venus)
  runTechnical(ctx.symbols[0] ?? "", []);
  // Probability
  runProbability(0, 0);
  // News
  runNewsMacro([]);
  // Live monitor
  runLiveMonitor(ctx.symbols, ctx.prices);
  state = transition(state, "CROSS_VALIDATED");
  // Risk
  const risk = runRisk({
    equity: ctx.equity, maxRiskPct: ctx.maxRiskPct, remainingDailyLossBudget: ctx.remainingDailyLossBudget,
    entryPrice: ctx.entryPrice, stopLoss: ctx.stopLoss, target1: ctx.target1, maxPositionPct: ctx.maxPositionPct,
    direction: ctx.direction, portfolioExposureExceeded: false, sectorCapExceeded: false, corrCapExceeded: false,
  });
  state = transition(state, "RISK_CHECKED");
  if (!risk.approved) {
    appendJournal({ lifecycle_state: "REJECTED", report_refs: [] });
    return { state: "REJECTED", vetoed: true };
  }
  state = "APPROVED";
  // Paper exec (idempotent)
  const execKey = makeKey([ctx.runId, ctx.symbols[0] ?? "X", "OPEN"]);
  if (!alreadyProcessed(execKey)) {
    runPaperExec(ctx.runId, ctx.symbols[0] ?? "X", "OPEN");
    markProcessed(execKey);
  }
  state = "MONITORING";
  appendJournal({ lifecycle_state: "JOURNALED", report_refs: [] });
  runPerformance({ trade_count: 0 });
  return { state, vetoed: false };
}