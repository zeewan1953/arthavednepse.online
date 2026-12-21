import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { applyAction, EMPTY_CONTROL, isPaused, readControl, writeControl } from "@/lib/agent/control";
import { computeFreshness, expectedEveryMs, failingSources } from "@/lib/agent/freshness";
import { heartbeatAgeMs, readHeartbeat, workerAlive, type WorkerHeartbeat } from "@/lib/agent/heartbeat";
import { emptyState } from "@/lib/agent/jobs";
import { validateDefinition } from "@/lib/agent/registry";
import type { RegistryFile } from "@/lib/agent/types";

const NOW = new Date("2026-12-14T18:00:00+05:45").getTime();

let dir = "";
let file = "";

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "agent-control-"));
  file = path.join(dir, "control.json");
});

afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

describe("control", () => {
  it("starts empty and saves pause/resume actions", async () => {
    expect(await readControl(file)).toEqual(EMPTY_CONTROL);
    let control = await applyAction(EMPTY_CONTROL, "pause", "aa", file);
    expect(control.paused).toEqual(["aa"]);
    expect(isPaused(control, "aa")).toBe(true);
    expect(isPaused(control, "bb")).toBe(false);

    control = await applyAction(control, "resume", "aa", file);
    expect(control.paused).toEqual([]);
    expect((await readControl(file)).paused).toEqual([]);
  });

  it("pauses and resumes everything", async () => {
    let control = await applyAction(EMPTY_CONTROL, "pause-all", undefined, file);
    expect(control.pausedAll).toBe(true);
    expect(isPaused(control, "anything")).toBe(true);
    control = await writeControl({ ...control, paused: ["aa"] }, file);
    control = await applyAction(control, "resume-all", undefined, file);
    expect(control.pausedAll).toBe(false);
    expect(control.paused).toEqual([]);
  });

  it("rejects actions that need a source and unknown actions", async () => {
    await expect(applyAction(EMPTY_CONTROL, "pause", undefined, file)).rejects.toThrow("sourceId");
    await expect(applyAction(EMPTY_CONTROL, "resume", undefined, file)).rejects.toThrow("sourceId");
    // @ts-expect-error - unknown action on purpose
    await expect(applyAction(EMPTY_CONTROL, "explode", undefined, file)).rejects.toThrow("unknown action");
  });

  it("writes valid JSON atomically", async () => {
    await applyAction(EMPTY_CONTROL, "pause", "aa", file);
    const parsed = JSON.parse(await fs.readFile(file, "utf-8"));
    expect(parsed.paused).toEqual(["aa"]);
    expect(parsed.updatedAt).toBeTruthy();
  });
});

describe("freshness", () => {
  const source = validateDefinition({
    id: "aa",
    name: "A",
    url: "https://example.com/a",
    method: "json-api",
    datasets: ["daily-bars"],
    schedule: { kind: "interval", minutes: 15 },
    rateLimit: { minIntervalMs: 60000, maxPerHour: 10 },
  });
  const daily = validateDefinition({
    id: "dd",
    name: "D",
    url: "https://example.com/d",
    method: "json-api",
    datasets: ["daily-bars"],
    schedule: { kind: "daily", time: "18:00" },
    rateLimit: { minIntervalMs: 60000, maxPerHour: 10 },
  });
  const reg: RegistryFile = { version: 1, updatedAt: "", sources: [source, daily] };

  it("computes the expected gap from the schedule", () => {
    expect(expectedEveryMs({ kind: "interval", minutes: 15 })).toBe(900_000);
    expect(expectedEveryMs({ kind: "daily", time: "18:00" })).toBe(86_400_000);
  });

  it("marks a never-run source stale and a fresh one not stale", () => {
    const fresh = { aa: { ...emptyState("aa"), status: "ok" as const, lastRunAt: NOW - 60_000, lastSuccessAt: NOW - 60_000 } };
    const rows = computeFreshness(reg, fresh, NOW);
    expect(rows.find((r) => r.sourceId === "aa")?.stale).toBe(false);
    expect(rows.find((r) => r.sourceId === "dd")?.stale).toBe(true);
    expect(rows.find((r) => r.sourceId === "dd")?.ageHours).toBeNull();
  });

  it("reports age, stale flag, dataset dates and availability", () => {
    const state = {
      ...emptyState("aa"),
      status: "ok" as const,
      lastSuccessAt: NOW - 3 * 60 * 60_000,
      lastDatasetDate: { "daily-bars": "2026-12-11" },
      availability: { ok: true, status: 200, latencyMs: 120, checkedAt: NOW - 1000 },
    };
    const row = computeFreshness(reg, { aa: state }, NOW).find((r) => r.sourceId === "aa");
    expect(row?.stale).toBe(true);
    expect(row?.ageHours).toBe(3);
    expect(row?.datasetDates["daily-bars"]).toBe("2026-12-11");
    expect(row?.availability?.ok).toBe(true);
  });

  it("ignores a disabled source for stale alerts", () => {
    const rows = computeFreshness({ ...reg, sources: [{ ...source, enabled: false }] }, {}, NOW);
    expect(rows[0].stale).toBe(false);
  });

  it("lists failing sources at the threshold", () => {
    const states = {
      aa: { ...emptyState("aa"), status: "failed" as const, consecutiveFailures: 1 },
      bb: { ...emptyState("bb"), status: "failed" as const, consecutiveFailures: 3 },
    };
    expect(failingSources(states, 1).sort()).toEqual(["aa", "bb"]);
    expect(failingSources(states, 2)).toEqual(["bb"]);
  });
});

describe("heartbeat", () => {
  it("reads a missing file as null and an old tick as not alive", () => {
    expect(heartbeatAgeMs(null, NOW)).toBeNull();
    const hb: WorkerHeartbeat = {
      pid: 1,
      state: "running",
      startedAt: new Date(NOW - 60_000).toISOString(),
      lastTickAt: new Date(NOW - 10_000).toISOString(),
      lastOk: true,
      ticks: 3,
      consecutiveFailures: 0,
      lastError: null,
      baseUrl: "http://127.0.0.1:3121",
      dryRun: true,
    };
    expect(heartbeatAgeMs(hb, NOW)).toBe(10_000);
    expect(workerAlive(hb, NOW, 60_000)).toBe(true);
    expect(workerAlive({ ...hb, lastTickAt: new Date(NOW - 5 * 60_000).toISOString() }, NOW, 60_000)).toBe(false);
    expect(workerAlive({ ...hb, state: "stopped" }, NOW)).toBe(false);
  });

  it("returns null for an unreadable heartbeat file", async () => {
    expect(await readHeartbeat(path.join(dir, "missing.json"))).toBeNull();
  });
});
