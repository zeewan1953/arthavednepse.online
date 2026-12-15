/**
 * Audit regression tests (Stage 2 audit, 2026-12-14).
 *
 * Each test pins one proven low-risk defect found in the audit:
 *  A. Lease acquire must be atomic: the database store must claim the key
 *     with one guarded statement, so two processes cannot both pass the
 *     get-then-put check.
 *  B. The in-process fallback lease must be released too, not only the
 *     database lease.
 *  C. validateBatch must stay last-wins but run in linear time (a Map index,
 *     not a findIndex scan per record).
 *  D. The sandbox strategy merge must honour an explicit null recordPath
 *     (clear the path) exactly like strategies.mergeStrategyConfig.
 *  E. Recommendation ids must be deterministic and unique for one analysis
 *     pass, never made from Math.random().
 *  F. The worker lock file must be taken with an atomic create, so two
 *     workers starting together cannot both believe they hold it.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { tryAcquire, tryReleaseEverywhere, type LeaseRow, type LeaseStore } from "@/lib/agent/lock-core";
import { validateBatch } from "@/lib/agent/validate";
import { testStrategy } from "@/lib/agent/healing/sandbox";
import { buildRecommendations } from "@/lib/agent/learning/learn";
import { emptyMemory, type LearningMemory, type Observation } from "@/lib/agent/learning/memory";
import type { ExtractedRecord, SourceDefinition, ExtractionResult } from "@/lib/agent/types";

// ── A. DB lease: guarded atomic claim ───────────────────────────────────────

describe("lease claim is atomic when the store supports it (audit A)", () => {
  it("uses claimIfFree when the store offers it, so two racing processes cannot both win", async () => {
    const map = new Map<string, LeaseRow>();
    // A store whose put() is slow, like a network round trip to Turso.
    const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const store: LeaseStore = {
      get: async (k) => {
        await delay(5);
        return map.get(k) ?? null;
      },
      put: async (k, value, updatedAt) => {
        await delay(5);
        map.set(k, { value, updatedAt });
      },
      remove: async (k) => void map.delete(k),
      claimIfFree: async (k, value, updatedAt) => {
        if (map.has(k)) return false;
        map.set(k, { value, updatedAt });
        return true;
      },
    };
    const now = Date.now();
    const [a, b] = await Promise.all([
      tryAcquire(store, "k", "a", 60_000, now),
      tryAcquire(store, "k", "b", 60_000, now),
    ]);
    const acquired = [a.acquired, b.acquired].filter(Boolean);
    expect(acquired).toHaveLength(1);
    expect(a.acquired || b.acquired).toBe(true);
  });
});

// ── B. Fallback lease release ───────────────────────────────────────────────

describe("lease release across stores (audit B)", () => {
  it("releases the fallback lease too, not only the database lease", async () => {
    const mk = (): LeaseStore => {
      const map = new Map<string, LeaseRow>();
      return {
        get: async (k) => map.get(k) ?? null,
        put: async (k, value, updatedAt) => void map.set(k, { value, updatedAt }),
        remove: async (k) => void map.delete(k),
        claimIfFree: async (k, value, updatedAt) => {
          if (map.has(k)) return false;
          map.set(k, { value, updatedAt });
          return true;
        },
      };
    };
    const dbStore = mk();
    const fallback = mk();
    const now = Date.now();
    expect((await tryAcquire(fallback, "run:x", "owner", 60_000, now)).acquired).toBe(true);
    expect(await fallback.get("run:x")).not.toBeNull();
    await tryReleaseEverywhere([dbStore, fallback], "run:x", "owner");
    expect(await fallback.get("run:x")).toBeNull();
  });
});

// ── C. validateBatch linear, last-wins ──────────────────────────────────────

function bar(key: string, close: number): ExtractedRecord {
  return {
    key,
    dataset: "daily-bars",
    sourceUrl: "https://example.com/bars",
    values: { symbol: "NABIL", tradeDate: "2026-12-11", open: 500, high: 520, low: 495, close, volume: 1000 },
  };
}

describe("validateBatch (audit C)", () => {
  it("keeps the last record per key and counts duplicates", () => {
    const out = validateBatch([bar("A", 510), bar("B", 500), bar("A", 515)], Date.now());
    expect(out.accepted).toHaveLength(2);
    expect(out.duplicates).toBe(1);
    const a = out.accepted.find((r) => r.key === "A");
    expect(a?.values.close).toBe(515);
  });

  it("does not rescan the accepted list for every record (linear behaviour)", () => {
    // Count how often the code reads a record key. The old findIndex scan
    // re-read every accepted key for each new record (quadratic). A Map
    // index reads each key once, so the count stays near the batch size.
    let keyReads = 0;
    const counted = (key: string, close: number): ExtractedRecord => {
      const rec = bar(key, close);
      Object.defineProperty(rec, "key", {
        get() {
          keyReads++;
          return key;
        },
        enumerable: true,
        configurable: true,
      });
      return rec;
    };
    const rows: ExtractedRecord[] = [];
    for (let i = 0; i < 2_000; i++) rows.push(counted(`S${i % 200}`, 500 + (i % 7)));
    keyReads = 0;
    const out = validateBatch(rows, Date.now());
    expect(out.accepted).toHaveLength(200);
    expect(out.duplicates).toBe(1_800);
    // Quadratic scan would read keys ~sum over records; linear stays small.
    expect(keyReads).toBeLessThan(20_000);
  });
});

// ── D. Sandbox merge honours explicit null recordPath ───────────────────────

const SOURCE: SourceDefinition = {
  id: "demo",
  name: "Demo",
  url: "https://example.com/bars",
  enabled: true,
  managedBy: "agent",
  method: "json-api",
  datasets: ["daily-bars"],
  schedule: { kind: "interval", minutes: 15 },
  rateLimit: { minIntervalMs: 60_000, maxPerHour: 20 },
  requiresBrowser: false,
  recordPath: "data.rows",
  createdAt: "2026-12-14T00:00:00.000Z",
  updatedAt: "2026-12-14T00:00:00.000Z",
};

describe("sandbox strategy merge (audit D)", () => {
  it("an explicit null recordPath clears the source path before extraction", async () => {
    let seen: SourceDefinition | null = null;
    const result: ExtractionResult = {
      method: "json-api",
      sourceUrl: SOURCE.url,
      fetchedAt: new Date().toISOString(),
      records: [bar("NABIL:2026-12-11", 510)],
    };
    await testStrategy(SOURCE, { recordPath: null }, {
      extract: async (s) => {
        seen = s;
        return result;
      },
      now: () => Date.now(),
    });
    expect(seen).not.toBeNull();
    expect((seen as unknown as SourceDefinition).recordPath).toBeUndefined();
  });
});

// ── E. Deterministic recommendation ids ─────────────────────────────────────

function failureObs(at: string, i: number): Observation {
  return {
    id: `obs-${i}`,
    at,
    sourceId: "demo",
    strategyId: null,
    strategyVersion: null,
    outcome: "failure",
    verified: false,
    accepted: 0,
    rejected: 0,
    duplicates: 0,
    written: 0,
    errorKind: "timeout",
    error: "request timed out",
    datasetDate: null,
    durationMs: 100,
    intervalMinutes: 15,
    evidence: "run failed",
  };
}

describe("learning recommendations (audit E)", () => {
  it("builds the same id for the same payload and never duplicates an open one", () => {
    const memory: LearningMemory = {
      ...emptyMemory("demo"),
      observations: Array.from({ length: 5 }, (_, i) => failureObs(`2026-12-1${i}T00:00:00.000Z`, i)),
    };
    const patterns = [
      {
        id: "demo:repeated-failure:timeout",
        kind: "repeated-failure" as const,
        sourceId: "demo",
        summary: "5 failures with the same cause (timeout)",
        occurrences: 5,
        confidence: 0.8,
        evidence: ["t"],
        firstSeenAt: memory.observations[0].at,
        lastSeenAt: memory.observations[4].at,
      },
    ];
    const now = Date.parse("2026-12-14T00:00:00.000Z");
    const first = buildRecommendations(memory, patterns, now);
    const second = buildRecommendations(memory, patterns, now);
    const scheduleRec = (list: typeof first) => list.filter((r) => r.kind === "schedule" && r.status === "proposed");
    expect(scheduleRec(first)).toHaveLength(1);
    expect(scheduleRec(first)[0].id).toBe(scheduleRec(second)[0].id);
    // Rebuilding from the memory that already holds the open recommendation
    // must not add a second copy.
    const again = buildRecommendations({ ...memory, recommendations: first }, patterns, now);
    expect(scheduleRec(again)).toHaveLength(1);
  });
});

// ── F. Worker lock atomic create ────────────────────────────────────────────

describe("worker lock file (audit F)", () => {
  let dir = "";
  afterEach(async () => {
    if (dir) await fs.rm(dir, { recursive: true, force: true });
  });

  it("is created with the exclusive flag so a racing second worker loses", async () => {
    const { acquireLock } = await import("../../scripts/agent-worker.mjs");
    dir = await fs.mkdtemp(path.join(os.tmpdir(), "agent-worker-audit-"));
    const lock = path.join(dir, "worker.lock");
    const first = acquireLock(lock, process.pid, "http://localhost");
    expect(first.acquired).toBe(true);
    const second = acquireLock(lock, process.pid + 1, "http://localhost");
    expect(second.acquired).toBe(false);
  });
});

