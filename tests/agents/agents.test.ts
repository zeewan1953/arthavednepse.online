import { test, expect } from "vitest";
import { runRisk } from "../../src/lib/agents/agent07Risk";
import { runHealing } from "../../src/lib/agents/agent06Healing";
import { runPaperExec } from "../../src/lib/agents/agent08PaperExec";
import { resetIdempotency } from "../../src/lib/agents/idempotency";
import { canTransition } from "../../src/lib/agents/stateMachine";

test("risk veto rejects rr below 2", () => {
  const r = runRisk({ equity: 100000, maxRiskPct: 0.01, remainingDailyLossBudget: 100000, entryPrice: 100, stopLoss: 99, target1: 101, maxPositionPct: 0.2, direction: "LONG", portfolioExposureExceeded: false, sectorCapExceeded: false, corrCapExceeded: false });
  expect(r.approved).toBe(false);
  expect(r.veto_reason).toBe("rr_below_2");
});

test("healing blocks on stale", () => {
  const r = runHealing({ bars: 100, expectedBars: 100, lastTs: new Date(Date.now() - 10 * 60 * 1000).toISOString(), nowTs: new Date().toISOString() });
  expect(r.block_new_entries).toBe(true);
});

test("idempotency skips duplicate", () => {
  resetIdempotency();
  const a = runPaperExec("R1", "ADBL", "OPEN");
  const b = runPaperExec("R1", "ADBL", "OPEN");
  expect(a.action).toBe("OPEN");
  expect(b.action).toBe("SKIP");
});

test("state machine invalid transition throws", () => {
  expect(canTransition("REJECTED", "APPROVED")).toBe(false);
});