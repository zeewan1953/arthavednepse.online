import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { readAudit } from "@/lib/agent/healing/audit";
import { applyScheduleOverrides, buildObservation, decideRecommendation } from "@/lib/agent/learning/engine";
import { analyze, confidenceFor, detectPatterns, statsFor } from "@/lib/agent/learning/learn";
import {
  addObservation,
  emptyMemory,
  observationId,
  pruneObservations,
  readMemory,
  readOverrides,
  writeMemory,
  type LearningMemory,
  type Observation,
} from "@/lib/agent/learning/memory";
import { validateDefinition } from "@/lib/agent/registry";
import type { RunOutcome } from "@/lib/agent/types";

const NOW = new Date("2026-12-14T18:00:00+05:45").getTime();

let dir = "";
let auditDir = "";

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "agent-learn-"));
  auditDir = path.join(dir, "audit");
});

afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

const source = validateDefinition({
  id: "src-aa",
  name: "A",
  url: "https://example.com/a",
  method: "html",
  datasets: ["daily-bars"],
  schedule: { kind: "interval", minutes: 15 },
  rateLimit: { minIntervalMs: 60000, maxPerHour: 10 },
});

function outcome(patch: Partial<RunOutcome> = {}): RunOutcome {
  return {
    sourceId: source.id,
    status: "ok",
    startedAt: NOW,
    durationMs: 100,
    fetched: 1,
    accepted: 1,
    rejected: 0,
    duplicates: 0,
    written: 0,
    changed: true,
    ...patch,
  };
}

function obs(patch: Partial<Observation> = {}): Observation {
  const base: Observation = {
    id: Math.random().toString(36).slice(2),
    at: new Date(NOW).toISOString(),
    sourceId: source.id,
    strategyId: null,
    strategyVersion: null,
    outcome: "success",
    verified: true,
    accepted: 1,
    rejected: 0,
    duplicates: 0,
    written: 0,
    errorKind: null,
    error: null,
    datasetDate: "2026-12-14",
    durationMs: 100,
    intervalMinutes: 15,
    evidence: "ok",
  };
  return { ...base, ...patch };
}

describe("observations", () => {
  it("marks only a clean, validated run as verified", () => {
    const good = buildObservation({ source, outcome: outcome(), strategy: null, datasetDate: "2026-12-14", now: NOW });
    expect(good.verified).toBe(true);
    expect(good.outcome).toBe("success");

    const partial = buildObservation({ source, outcome: outcome({ rejected: 2 }), strategy: null, datasetDate: null, now: NOW });
    expect(partial.verified).toBe(false);
    expect(partial.outcome).toBe("success");

    const failed = buildObservation({
      source,
      outcome: outcome({ status: "failed", accepted: 0, error: "table 0 is missing or empty" }),
      strategy: { id: "v1", version: 1 },
      datasetDate: null,
      now: NOW,
    });
    expect(failed.verified).toBe(false);
    expect(failed.outcome).toBe("failure");
    expect(failed.errorKind).toBe("selector-broken");
    expect(failed.strategyVersion).toBe(1);
  });

  it("classifies access walls and downtime as failures, never as success", () => {
    const blocked = buildObservation({
      source,
      outcome: outcome({ status: "failed", error: "access denied (403)" }),
      strategy: null,
      datasetDate: null,
      now: NOW,
    });
    expect(blocked.errorKind).toBe("access-restricted");
    expect(blocked.verified).toBe(false);
  });

  it("prevents duplicate learning records", () => {
    const o = obs({ id: observationId({ sourceId: source.id, at: "t", strategyId: null, outcome: "success", accepted: 1, rejected: 0 }) });
    const first = addObservation(emptyMemory(source.id), o, NOW);
    const second = addObservation(first.memory, o, NOW);
    expect(first.added).toBe(true);
    expect(second.added).toBe(false);
    expect(second.memory.observations).toHaveLength(1);
  });

  it("applies retention and a bounded size", () => {
    const old = obs({ at: new Date(NOW - 120 * 86_400_000).toISOString() });
    const fresh = Array.from({ length: 5 }, (_, i) => obs({ at: new Date(NOW - i * 1000).toISOString() }));
    const kept = pruneObservations([old, ...fresh], NOW, 3);
    expect(kept).toHaveLength(3);
    expect(kept.some((o) => o.at === old.at)).toBe(false);
  });
});

describe("analysis", () => {
  it("computes per-strategy performance", () => {
    const rows = [
      obs({ strategyId: "v1", strategyVersion: 1 }),
      obs({ strategyId: "v1", strategyVersion: 1 }),
      obs({ strategyId: "v2", strategyVersion: 2, outcome: "failure", verified: false, accepted: 0 }),
    ];
    const stats = statsFor(rows);
    expect(stats.total).toBe(3);
    expect(stats.verified).toBe(2);
    const v1 = stats.perStrategy.find((s) => s.strategyId === "v1");
    const v2 = stats.perStrategy.find((s) => s.strategyId === "v2");
    expect(v1?.successRate).toBe(1);
    expect(v2?.successRate).toBe(0);
  });

  it("detects repeated failures only from three or more equal causes", () => {
    const two = emptyMemory(source.id);
    two.observations = [1, 2].map(() => obs({ outcome: "failure", verified: false, errorKind: "timeout" }));
    expect(detectPatterns(two, NOW).some((p) => p.kind === "repeated-failure")).toBe(false);

    const three = emptyMemory(source.id);
    three.observations = [1, 2, 3].map(() => obs({ outcome: "failure", verified: false, errorKind: "timeout" }));
    const pattern = detectPatterns(three, NOW).find((p) => p.kind === "repeated-failure");
    expect(pattern?.occurrences).toBe(3);
    expect(pattern?.confidence).toBeGreaterThan(0.5);
    expect(pattern?.evidence.length).toBe(3);
  });

  it("detects a data quality anomaly", () => {
    const memory = emptyMemory(source.id);
    memory.observations = [1, 2, 3].map(() => obs({ accepted: 5, rejected: 3, verified: false }));
    const pattern = detectPatterns(memory, NOW).find((p) => p.kind === "quality-anomaly");
    expect(pattern).toBeDefined();
    expect(pattern?.summary).toContain("failed validation");
  });

  it("detects a strategy regression and recommends the better version", () => {
    const memory = emptyMemory(source.id);
    memory.observations = [
      ...[1, 2, 3].map(() => obs({ strategyId: "v1", strategyVersion: 1 })),
      ...[1, 2, 3].map((i) =>
        obs({
          strategyId: "v2",
          strategyVersion: 2,
          outcome: "failure",
          verified: false,
          accepted: 0,
          at: new Date(NOW + i * 60_000).toISOString(),
        }),
      ),
    ];
    const analyzed = analyze(memory, NOW);
    expect(analyzed.patterns.some((p) => p.kind === "strategy-regression")).toBe(true);
    const rec = analyzed.recommendations.find((r) => r.kind === "strategy");
    expect(rec?.payload.strategyId).toBe("v1");
    expect(rec?.status).toBe("proposed");
    expect(rec?.evidence.length).toBeGreaterThan(0);
  });

  it("recommends a slower schedule after repeated failures", () => {
    const memory = emptyMemory(source.id);
    memory.observations = [1, 2, 3].map(() => obs({ outcome: "failure", verified: false, errorKind: "timeout", intervalMinutes: 15 }));
    const analyzed = analyze(memory, NOW);
    const rec = analyzed.recommendations.find((r) => r.kind === "schedule");
    expect(rec?.payload.intervalMinutes).toBe(30);
    expect(rec?.confidence).toBeGreaterThan(0);
  });

  it("does not duplicate an open recommendation", () => {
    const memory = emptyMemory(source.id);
    memory.observations = [1, 2, 3].map(() => obs({ outcome: "failure", verified: false, errorKind: "timeout", intervalMinutes: 15 }));
    const once = analyze(memory, NOW);
    const twice = analyze(once, NOW);
    expect(twice.recommendations.filter((r) => r.kind === "schedule")).toHaveLength(1);
  });

  it("scores confidence from samples and consistency", () => {
    expect(confidenceFor(0, 0)).toBe(0);
    expect(confidenceFor(2, 1)).toBeLessThan(confidenceFor(10, 1));
    expect(confidenceFor(100, 1)).toBeLessThanOrEqual(0.95);
  });
});

describe("persistence and admin decisions", () => {
  it("keeps memory across a restart", async () => {
    const memory = emptyMemory(source.id);
    memory.observations = [obs()];
    await writeMemory(memory, dir);
    const reloaded = await readMemory(source.id, dir);
    expect(reloaded.observations).toHaveLength(1);
    expect(reloaded.observations[0].sourceId).toBe(source.id);
  });

  it("approves a schedule recommendation and applies the override", async () => {
    const memory: LearningMemory = emptyMemory(source.id);
    memory.recommendations = [
      {
        id: "rec-1",
        sourceId: source.id,
        kind: "schedule",
        status: "proposed",
        confidence: 0.7,
        evidence: ["three timeouts"],
        payload: { intervalMinutes: 30 },
        createdAt: new Date(NOW).toISOString(),
        updatedAt: new Date(NOW).toISOString(),
      },
    ];
    await writeMemory(memory, dir);

    const result = await decideRecommendation(source.id, "rec-1", "approve", dir, auditDir);
    expect(result.recommendation.status).toBe("approved");
    expect((await readOverrides(dir))[source.id].intervalMinutes).toBe(30);

    const reg = { version: 1, updatedAt: "", sources: [source] };
    const merged = await applyScheduleOverrides(reg, dir);
    expect(merged.sources[0].schedule).toEqual({ kind: "interval", minutes: 30 });
    expect(source.schedule).toEqual({ kind: "interval", minutes: 15 });
  });

  it("rolls back an approved schedule and restores the registry value", async () => {
    const memory: LearningMemory = emptyMemory(source.id);
    memory.recommendations = [
      {
        id: "rec-2",
        sourceId: source.id,
        kind: "schedule",
        status: "approved",
        confidence: 0.7,
        evidence: ["lag"],
        payload: { intervalMinutes: 5 },
        createdAt: new Date(NOW).toISOString(),
        updatedAt: new Date(NOW).toISOString(),
      },
    ];
    await writeMemory(memory, dir);
    await decideRecommendation(source.id, "rec-2", "approve", dir, auditDir);

    const rolled = await decideRecommendation(source.id, "rec-2", "rollback", dir, auditDir);
    expect(rolled.overrideRemoved).toBe(true);
    expect(rolled.recommendation.status).toBe("disabled");
    expect((await readOverrides(dir))[source.id]).toBeUndefined();
    const merged = await applyScheduleOverrides({ version: 1, updatedAt: "", sources: [source] }, dir);
    expect(merged.sources[0].schedule).toEqual({ kind: "interval", minutes: 15 });
  });

  it("rejects a recommendation without applying it", async () => {
    const memory: LearningMemory = emptyMemory(source.id);
    memory.recommendations = [
      {
        id: "rec-3",
        sourceId: source.id,
        kind: "strategy",
        status: "proposed",
        confidence: 0.6,
        evidence: ["v1 better"],
        payload: { strategyId: "v1" },
        createdAt: new Date(NOW).toISOString(),
        updatedAt: new Date(NOW).toISOString(),
      },
    ];
    await writeMemory(memory, dir);
    const result = await decideRecommendation(source.id, "rec-3", "reject", dir, auditDir);
    expect(result.recommendation.status).toBe("rejected");
    expect(await readOverrides(dir)).toEqual({});
  });

  it("audits every learning decision", async () => {
    const memory: LearningMemory = emptyMemory(source.id);
    memory.recommendations = [
      {
        id: "rec-4",
        sourceId: source.id,
        kind: "schedule",
        status: "proposed",
        confidence: 0.5,
        evidence: ["x"],
        payload: { intervalMinutes: 30 },
        createdAt: new Date(NOW).toISOString(),
        updatedAt: new Date(NOW).toISOString(),
      },
    ];
    await writeMemory(memory, dir);
    await decideRecommendation(source.id, "rec-4", "approve", dir, auditDir);
    await decideRecommendation(source.id, "rec-4", "rollback", dir, auditDir);
    const entries = await readAudit(auditDir);
    expect(entries.map((e) => e.action)).toEqual(["approval", "rollback"]);
    expect(entries.every((e) => e.actor === "admin")).toBe(true);
  });

  it("fails cleanly for an unknown recommendation", async () => {
    await expect(decideRecommendation(source.id, "missing", "approve", dir, auditDir)).rejects.toThrow("not found");
  });
});
