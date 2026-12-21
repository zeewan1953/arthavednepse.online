import { test, expect, vi } from "vitest";
vi.mock("@/lib/db",()=>({execute:async()=>({rows:[]})}));
import { runRisk } from "../../src/lib/agents/agent07Risk";
import { runHealing } from "../../src/lib/agents/agent06Healing";
import { runPaperExec } from "../../src/lib/agents/agent08PaperExec";
import { resetIdempotency } from "../../src/lib/agents/idempotency";
import { canTransition } from "../../src/lib/agents/stateMachine";
import { resetPersistenceMemory } from "../../src/lib/agents/persistence";
import { runProbability } from "../../src/lib/agents/agent05Probability";

test("risk veto rejects rr below 2", () => {
  const r = runRisk({ equity: 100000, maxRiskPct: 0.01, remainingDailyLossBudget: 100000, entryPrice: 100, stopLoss: 99, target1: 101, maxPositionPct: 0.2, direction: "LONG", portfolioExposureExceeded: false, sectorCapExceeded: false, corrCapExceeded: false });
  expect(r.approved).toBe(false);
  expect(r.veto_reason).toBe("rr_below_2");
});

test("healing blocks on stale", () => {
  const r = runHealing({ bars: 100, expectedBars: 100, lastTs: new Date(Date.now() - 10 * 60 * 1000).toISOString(), nowTs: new Date().toISOString() });
  expect(r.block_new_entries).toBe(true);
});

test("idempotency skips duplicate", async () => {
  resetPersistenceMemory();
  const executor=async()=>({ok:true,orderId:"paper-1"});
  const a = await runPaperExec("R1", "ADBL", "OPEN",executor);
  const b = await runPaperExec("R1", "ADBL", "OPEN",executor);
  expect(a.action).toBe("OPEN");
  expect(b.action).toBe("SKIP");
});

test("state machine invalid transition", () => {
  expect(canTransition("REJECTED", "APPROVED")).toBe(false);
});

test("low sample flag and drawdown cap", () => {
  const p = runProbability(5, 10);
  expect(p.calibration_notes).toContain("LOW_SAMPLE");
  const r = runRisk({ equity: 100000, maxRiskPct: 0.01, remainingDailyLossBudget: 100000, entryPrice: 100, stopLoss: 98, target1: 104, maxPositionPct: 0.2, direction: "LONG", drawdownPct: 20, portfolioExposureExceeded: false, sectorCapExceeded: false, corrCapExceeded: false });
  expect(r.approved).toBe(true);
});

test("restart recovery checkpoint", async () => {
  const { checkpointSave, checkpointLoad } = await import("../../src/lib/agents/persistence");
  await checkpointSave("RUN-X", "K", "MONITORING", { n: 1 });
  const c = await checkpointLoad("RUN-X", "K");
  expect(c?.state).toBe("MONITORING");
});