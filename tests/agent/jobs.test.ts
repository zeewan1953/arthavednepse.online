import { describe, expect, it } from "vitest";

import { buildHealth } from "@/lib/agent/health";
import { computeNextRun, emptyState, isDue, isStale, nextBackoffMs, nptMinutes, pruneRuns, rateLimitAllows } from "@/lib/agent/jobs";
import { leaseState, parseLease, tryAcquire, tryRelease, type LeaseStore } from "@/lib/agent/lock-core";
import type { RegistryFile, SourceDefinition } from "@/lib/agent/types";
import { validateDefinition } from "@/lib/agent/registry";

const NOW = new Date("2026-12-14T10:30:00+05:45").getTime();

function memoryStore(): LeaseStore {
  const map = new Map<string, { value: string; updatedAt: number }>();
  return {
    get: async (k) => map.get(k) ?? null,
    put: async (k, value, updatedAt) => void map.set(k, { value, updatedAt }),
    remove: async (k) => void map.delete(k),
  };
}

describe("schedule", () => {
  it("adds the interval to the current time", () => {
    expect(computeNextRun({ kind: "interval", minutes: 15 }, NOW)).toBe(NOW + 15 * 60_000);
  });

  it("moves a passed daily time to the next day", () => {
    const next = computeNextRun({ kind: "daily", time: "09:00" }, NOW);
    const diffMin = (next - NOW) / 60_000;
    expect(diffMin).toBeGreaterThan(0);
    expect(diffMin).toBeLessThanOrEqual(1440);
    expect(nptMinutes(next)).toBe(9 * 60);
  });

  it("is due when no next run is stored, or the time has come", () => {
    const state = emptyState("x");
    expect(isDue(state, { kind: "interval", minutes: 5 }, NOW)).toBe(true);
    state.nextRunAt = NOW + 60_000;
    expect(isDue(state, { kind: "interval", minutes: 5 }, NOW)).toBe(false);
    expect(isDue(state, { kind: "interval", minutes: 5 }, NOW + 61_000)).toBe(true);
  });

  it("marks a job stale after the grace window", () => {
    const state = emptyState("x");
    expect(isStale(state, NOW)).toBe(true);
    state.lastRunAt = NOW;
    state.nextRunAt = NOW + 60_000;
    expect(isStale(state, NOW + 60_000 + 1_000)).toBe(false);
    expect(isStale(state, NOW + 60 * 60_000)).toBe(true);
  });
});

describe("retry backoff", () => {
  it("doubles and caps", () => {
    expect(nextBackoffMs(1, 1000, 8000)).toBe(1000);
    expect(nextBackoffMs(2, 1000, 8000)).toBe(2000);
    expect(nextBackoffMs(3, 1000, 8000)).toBe(4000);
    expect(nextBackoffMs(9, 1000, 8000)).toBe(8000);
  });
});

describe("rate limit", () => {
  const limit = { minIntervalMs: 60_000, maxPerHour: 3 };

  it("blocks a run inside the minimum gap", () => {
    const state = { ...emptyState("x"), lastRunAt: NOW - 30_000 };
    expect(rateLimitAllows(state, limit, NOW).allowed).toBe(false);
  });

  it("blocks above the hourly cap and forgets old runs", () => {
    const runs = [NOW - 3000, NOW - 2000, NOW - 1000];
    const state = { ...emptyState("x"), lastRunAt: NOW - 120_000, recentRuns: runs };
    expect(rateLimitAllows(state, limit, NOW).allowed).toBe(false);
    expect(rateLimitAllows(state, limit, NOW + 61 * 60_000).allowed).toBe(true);
    expect(pruneRuns(runs, NOW + 61 * 60_000)).toEqual([]);
  });
});

describe("leases", () => {
  it("parses and classifies a lease value", () => {
    expect(parseLease(null)).toBeNull();
    expect(parseLease("broken")).toBeNull();
    expect(parseLease("owner|123")).toEqual({ owner: "owner", expiresAt: 123 });
    expect(leaseState(null, NOW)).toBe("free");
    expect(leaseState({ value: "a|1", updatedAt: 0 }, NOW)).toBe("expired");
    expect(leaseState({ value: "a|9999999999999", updatedAt: 0 }, NOW)).toBe("held");
  });

  it("lets one owner in, blocks the second, then allows after release", async () => {
    const store = memoryStore();
    expect((await tryAcquire(store, "k", "a", 60_000, NOW)).acquired).toBe(true);
    const second = await tryAcquire(store, "k", "b", 60_000, NOW);
    expect(second.acquired).toBe(false);
    expect(second.heldBy).toBe("a");
    expect(await tryRelease(store, "k", "b")).toBe(false);
    expect(await tryRelease(store, "k", "a")).toBe(true);
    expect((await tryAcquire(store, "k", "b", 60_000, NOW)).acquired).toBe(true);
  });

  it("takes over an expired lease", async () => {
    const store = memoryStore();
    await tryAcquire(store, "k", "a", 1_000, NOW);
    expect((await tryAcquire(store, "k", "b", 1_000, NOW + 2_000)).acquired).toBe(true);
  });
});

describe("health", () => {
  const source: SourceDefinition = validateDefinition({
    id: "new-site",
    name: "New site",
    url: "https://example.com",
    method: "json-api",
    datasets: ["daily-bars"],
    schedule: { kind: "interval", minutes: 15 },
    rateLimit: { minIntervalMs: 60000, maxPerHour: 10 },
  });
  const reg: RegistryFile = { version: 1, updatedAt: "", sources: [source] };

  it("is ok before the first run", () => {
    const health = buildHealth(reg, {}, NOW);
    expect(health.registryOk).toBe(true);
    expect(health.ok).toBe(false);
    expect(health.problems[0]).toContain("never ran");
  });

  it("is ok after a fresh success", () => {
    const state = { ...emptyState("new-site"), status: "ok" as const, lastRunAt: NOW, lastSuccessAt: NOW, nextRunAt: NOW + 60_000 };
    const health = buildHealth(reg, { "new-site": state }, NOW);
    expect(health.ok).toBe(true);
    expect(health.jobs.ok).toBe(1);
  });

  it("reports a failure and a stale job", () => {
    const failed = { ...emptyState("new-site"), status: "failed" as const, lastRunAt: NOW - 10_000, consecutiveFailures: 2, lastError: "boom", nextRunAt: NOW + 60_000 };
    expect(buildHealth(reg, { "new-site": failed }, NOW).problems.join(" ")).toContain("failed");

    const stale = {
      ...emptyState("new-site"),
      status: "ok" as const,
      lastRunAt: NOW - 30 * 60 * 60_000,
      lastSuccessAt: NOW - 30 * 60 * 60_000,
      nextRunAt: NOW - 3 * 60 * 60_000,
    };
    expect(buildHealth(reg, { "new-site": stale }, NOW).problems.length).toBeGreaterThan(0);
  });

  it("reports a registry error", () => {
    const health = buildHealth(null, {}, NOW, "bad json");
    expect(health.ok).toBe(false);
    expect(health.registryError).toBe("bad json");
  });
});
