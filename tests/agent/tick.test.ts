import { describe, expect, it } from "vitest";

import { EMPTY_CONTROL } from "@/lib/agent/control";
import { planTick, runTick, type TickDeps, type TickSummary } from "@/lib/agent/tick";
import type { JobState, RegistryFile, RunOutcome, SourceDefinition } from "@/lib/agent/types";
import { emptyState } from "@/lib/agent/jobs";
import { validateDefinition } from "@/lib/agent/registry";

const NOW = new Date("2026-12-14T18:00:00+05:45").getTime();

function source(id: string, minutes = 15, managedBy: "agent" | "existing" = "agent"): SourceDefinition {
  return validateDefinition({
    id,
    name: id,
    url: "https://example.com/" + id,
    method: "json-api",
    datasets: ["daily-bars"],
    schedule: { kind: "interval", minutes },
    rateLimit: { minIntervalMs: 60_000, maxPerHour: 20 },
    managedBy,
  });
}

function registry(sources: SourceDefinition[]): RegistryFile {
  return { version: 1, updatedAt: "", sources };
}

function ok(sourceId: string): RunOutcome {
  return { sourceId, status: "ok", startedAt: NOW, durationMs: 10, fetched: 1, accepted: 1, rejected: 0, duplicates: 0, written: 0, changed: true };
}

describe("planTick", () => {
  it("runs a job with no state and skips a job that is not due", () => {
    const due = source("due");
    const later = source("later");
    const states: Record<string, JobState> = {
      later: { ...emptyState("later"), nextRunAt: NOW + 60_000, lastRunAt: NOW },
    };
    const plan = planTick(registry([due, later]), states, EMPTY_CONTROL, NOW, 5);
    expect(plan.run.map((s) => s.id)).toEqual(["due"]);
    expect(plan.skipped).toEqual([{ id: "later", reason: "not-due" }]);
  });

  it("recovers a missed schedule: an old nextRunAt runs now", () => {
    const missed = source("missed");
    const states = { missed: { ...emptyState("missed"), lastRunAt: NOW - 86_400_000, nextRunAt: NOW - 3_600_000 } };
    expect(planTick(registry([missed]), states, EMPTY_CONTROL, NOW, 5).run.map((s) => s.id)).toEqual(["missed"]);
  });

  it("never plans an existing collector", () => {
    const plan = planTick(registry([source("old", 15, "existing")]), {}, EMPTY_CONTROL, NOW, 5);
    expect(plan.run).toEqual([]);
  });

  it("respects pause-all, a paused source and the cap", () => {
    const a = source("aa");
    const b = source("bb");
    const reg = registry([a, b]);

    expect(planTick(reg, {}, { ...EMPTY_CONTROL, pausedAll: true }, NOW, 5).skipped.every((s) => s.reason === "paused")).toBe(true);

    const onePaused = planTick(reg, {}, { ...EMPTY_CONTROL, paused: ["aa"] }, NOW, 5);
    expect(onePaused.run.map((s) => s.id)).toEqual(["bb"]);

    const capped = planTick(reg, {}, EMPTY_CONTROL, NOW, 1);
    expect(capped.run).toHaveLength(1);
    expect(capped.skipped).toContainEqual({ id: "bb", reason: "cap" });
  });

  it("does not run a disabled source", () => {
    const disabled = { ...source("off"), enabled: false };
    expect(planTick(registry([disabled]), {}, EMPTY_CONTROL, NOW, 5).run).toEqual([]);
  });
});

function harness(reg: RegistryFile, initial: Record<string, JobState> = {}) {
  let states = { ...initial };
  const summaries: TickSummary[] = [];
  const deps: TickDeps = {
    now: () => NOW,
    loadRegistry: async () => reg,
    getState: async () => ({ ...states }),
    runSource: async (id) => {
      const prev = states[id] ?? emptyState(id);
      states[id] = { ...prev, status: "ok", lastRunAt: NOW, lastSuccessAt: NOW, nextRunAt: NOW + 15 * 60_000, consecutiveFailures: 0 };
      return ok(id);
    },
    onSummary: async (s) => void summaries.push(s),
  };
  return { deps, getStates: () => states, summaries };
}

describe("runTick", () => {
  it("runs due jobs and reports counts", async () => {
    const h = harness(registry([source("aa"), source("bb")]));
    const summary = await runTick(EMPTY_CONTROL, h.deps, { dryRun: true });
    expect(summary.ran).toHaveLength(2);
    expect(summary.ok).toBe(true);
    expect(summary.dryRun).toBe(true);
    expect(h.summaries).toHaveLength(1);
  });

  it("prevents a duplicate run on the next tick", async () => {
    const h = harness(registry([source("aa")]));
    await runTick(EMPTY_CONTROL, h.deps, { dryRun: true });
    const second = await runTick(EMPTY_CONTROL, h.deps, { dryRun: true });
    expect(second.ran).toHaveLength(0);
    expect(second.skipped).toEqual([{ id: "aa", reason: "not-due" }]);
  });

  it("does nothing when all collections are paused", async () => {
    const h = harness(registry([source("aa")]));
    const summary = await runTick({ pausedAll: true, paused: [], updatedAt: "" }, h.deps, { dryRun: true });
    expect(summary.ran).toHaveLength(0);
    expect(summary.notes[0]).toContain("paused");
  });

  it("reports a stale job and calls the notifier once", async () => {
    const old = NOW - 10 * 60 * 60_000;
    const h = harness(registry([source("aa")]), {
      aa: { ...emptyState("aa"), status: "ok", lastRunAt: old, lastSuccessAt: old, nextRunAt: NOW + 60 * 60_000 },
    });
    let notified = 0;
    const summary = await runTick(
      EMPTY_CONTROL,
      { ...h.deps, notify: async () => { notified++; return { sent: true }; } },
      { dryRun: true },
    );
    expect(summary.stale).toContain("aa");
    expect(notified).toBe(1);
    expect(summary.notified).toBe(true);
  });

  it("keeps a failing notifier from breaking the tick", async () => {
    const h = harness(registry([source("aa")]), {
      aa: { ...emptyState("aa"), status: "failed", lastRunAt: NOW, consecutiveFailures: 2, lastError: "boom", nextRunAt: NOW + 60_000 },
    });
    const summary = await runTick(
      EMPTY_CONTROL,
      { ...h.deps, notify: async () => { throw new Error("webhook down"); } },
      { dryRun: true },
    );
    expect(summary.notified).toBe(false);
    expect(summary.notifyError).toContain("webhook down");
    expect(summary.failed).toContain("aa");
  });

  it("turns a thrown run into a failed outcome instead of crashing", async () => {
    const h = harness(registry([source("aa")]));
    const summary = await runTick(
      EMPTY_CONTROL,
      { ...h.deps, runSource: async () => { throw new Error("exploded"); } },
      { dryRun: true },
    );
    expect(summary.ran[0].status).toBe("failed");
    expect(summary.ran[0].error).toContain("exploded");
    expect(summary.ok).toBe(false);
  });

  it("caps the number of runs per tick", async () => {
    const h = harness(registry([source("aa"), source("bb"), source("cc")]));
    const summary = await runTick(EMPTY_CONTROL, h.deps, { dryRun: true, maxRuns: 2 });
    expect(summary.ran).toHaveLength(2);
    expect(summary.skipped).toContainEqual({ id: "cc", reason: "cap" });
  });

  it("still runs when the registry cannot be read", async () => {
    const h = harness(registry([source("aa")]));
    const summary = await runTick(
      EMPTY_CONTROL,
      { ...h.deps, loadRegistry: async () => { throw new Error("bad json"); } },
      { dryRun: true },
    );
    expect(summary.ran).toHaveLength(0);
    expect(summary.notes.join(" ")).toContain("bad json");
  });
});
