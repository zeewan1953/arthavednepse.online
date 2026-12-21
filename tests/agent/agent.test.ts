import { describe, expect, it } from "vitest";

import { createAgent } from "@/lib/agent/agent";
import type { LeaseStore } from "@/lib/agent/lock-core";
import type { AgentDeps, AgentLogRow, ExtractedRecord, JobState, RegistryFile, SourceDefinition } from "@/lib/agent/types";

const BASE_SOURCE: SourceDefinition = {
  id: "demo-site",
  name: "Demo site",
  url: "https://example.com/bars",
  enabled: true,
  managedBy: "agent",
  method: "json-api",
  datasets: ["daily-bars"],
  schedule: { kind: "interval", minutes: 15 },
  rateLimit: { minIntervalMs: 60_000, maxPerHour: 20 },
  requiresBrowser: false,
  createdAt: "2026-12-14T00:00:00.000Z",
  updatedAt: "2026-12-14T00:00:00.000Z",
};

const RECORD: ExtractedRecord = {
  key: "NABIL:2026-12-11",
  dataset: "daily-bars",
  sourceUrl: "https://example.com/bars",
  values: { symbol: "NABIL", tradeDate: "2026-12-11", open: 500, high: 530, low: 498, close: 520, volume: 1200 },
};

function harness(patch: Partial<AgentDeps> & { source?: Partial<SourceDefinition> } = {}) {
  const clock = { now: new Date("2026-12-14T18:00:00+05:45").getTime() };
  let states: Record<string, JobState> = {};
  const writes: Array<{ accepted: number; source: string }> = [];
  const logs: AgentLogRow[] = [];
  const memory = new Map<string, string>();
  const lease: LeaseStore = {
    get: async (k) => {
      const value = memory.get(k);
      return value ? { value, updatedAt: clock.now } : null;
    },
    put: async (k, value) => void memory.set(k, value),
    remove: async (k) => void memory.delete(k),
  };

  const source: SourceDefinition = { ...BASE_SOURCE, ...(patch.source ?? {}) };
  const registry: RegistryFile = { version: 1, updatedAt: "", sources: [source] };

  const deps: AgentDeps = {
    now: () => clock.now,
    loadRegistry: async () => registry,
    extract: async () => ({
      method: "json-api",
      sourceUrl: source.url,
      fetchedAt: new Date(clock.now).toISOString(),
      records: [RECORD],
    }),
    marketOpen: () => false,
    write: async (_source, batch) => {
      writes.push({ accepted: batch.accepted.length, source: _source.id });
      return batch.accepted.length;
    },
    log: async (row) => void logs.push(row),
    lease: {
      acquire: async (key, owner, ttl) => {
        const held = memory.get(key);
        if (held) {
          const at = Number(held.slice(held.lastIndexOf("|") + 1));
          if (at > clock.now) return false;
        }
        memory.set(key, `${owner}|${clock.now + ttl}`);
        return true;
      },
      release: async (key) => void memory.delete(key),
    },
    getState: async () => ({ ...states }),
    saveState: async (next) => void (states = { ...next }),
    ...patch,
  };

  return { agent: createAgent(deps), clock, writes, logs, registry, source };
}

describe("runSource", () => {
  it("collects, validates and writes one good batch", async () => {
    const h = harness();
    const result = await h.agent.runSource("demo-site");
    expect(result.status).toBe("ok");
    expect(result.fetched).toBe(1);
    expect(result.accepted).toBe(1);
    expect(result.written).toBe(1);
    expect(h.writes).toEqual([{ accepted: 1, source: "demo-site" }]);
    expect(h.logs[0].status).toBe("ok");
  });

  it("skips the write when the batch did not change", async () => {
    const h = harness();
    await h.agent.runSource("demo-site");
    h.clock.now += 2 * 60_000;
    const second = await h.agent.runSource("demo-site");
    expect(second.status).toBe("skipped");
    expect(second.written).toBe(0);
    expect(h.writes).toHaveLength(1);
  });

  it("rejects bad rows and writes nothing", async () => {
    const bad = { ...RECORD, values: { ...RECORD.values, close: 0 } };
    const h = harness({
      extract: async () => ({ method: "json-api", sourceUrl: "https://example.com", fetchedAt: "", records: [bad] }),
    });
    const result = await h.agent.runSource("demo-site");
    expect(result.accepted).toBe(0);
    expect(result.rejected).toBe(1);
    expect(result.written).toBe(0);
    expect(h.writes).toHaveLength(0);
  });

  it("writes nothing in a dry run", async () => {
    const h = harness();
    const result = await h.agent.runSource("demo-site", { dryRun: true });
    expect(result.status).toBe("ok");
    expect(result.written).toBe(0);
    expect(h.writes).toHaveLength(0);
  });

  it("does not run a source owned by an existing collector", async () => {
    const h = harness({ source: { managedBy: "existing" } });
    const result = await h.agent.runSource("demo-site");
    expect(result.status).toBe("deferred");
    expect(result.deferred).toBe("source-exists");
  });

  it("defers while the market is open", async () => {
    const h = harness({ marketOpen: () => true });
    const result = await h.agent.runSource("demo-site");
    expect(result.deferred).toBe("market-open");
    expect(h.writes).toHaveLength(0);
  });

  it("defers when the rate limit is not met", async () => {
    const h = harness();
    await h.agent.runSource("demo-site");
    const blocked = await h.agent.runSource("demo-site");
    expect(blocked.deferred).toBe("rate-limit");
  });

  it("ignores the schedule, rate cap and market guard with force", async () => {
    const h = harness({ marketOpen: () => true });
    await h.agent.runSource("demo-site", { force: true });
    const again = await h.agent.runSource("demo-site", { force: true });
    expect(again.status).toBe("ok");
    expect(h.writes).toHaveLength(2);
  });

  it("defers when another run holds the lease", async () => {
    const h = harness();
    const future = h.clock.now + 60_000;
    const held: LeaseStore = {
      get: async () => ({ value: `other|${future}`, updatedAt: h.clock.now }),
      put: async () => {},
      remove: async () => {},
    };
    const agent = createAgent({
      now: () => h.clock.now,
      loadRegistry: async () => h.registry,
      extract: async () => { throw new Error("must not extract"); },
      marketOpen: () => false,
      write: async () => 0,
      log: async () => {},
      lease: {
        acquire: async () => {
          const row = await held.get("run:demo-site");
          return !(row && Number(row.value.split("|").pop()) > h.clock.now);
        },
        release: async () => {},
      },
      getState: async () => ({}),
      saveState: async () => {},
    });
    const result = await agent.runSource("demo-site");
    expect(result.status).toBe("deferred");
  });

  it("retries a failing source, then reports the failure with backoff", async () => {
    let calls = 0;
    const h = harness({
      extract: async () => {
        calls++;
        throw new Error("source timeout");
      },
    });
    const started = h.clock.now;
    const result = await h.agent.runSource("demo-site");
    expect(result.status).toBe("failed");
    expect(result.error).toContain("source timeout");
    expect(calls).toBe(3);
    const state = (await h.agent.health()).problems.join(" ");
    expect(state).toContain("demo-site");
    void started;
  }, 20_000);

  it("reports an unknown source without throwing", async () => {
    const h = harness();
    const result = await h.agent.runSource("missing");
    expect(result.status).toBe("skipped");
  });
});

describe("runDue", () => {
  it("runs only due, runnable sources", async () => {
    const h = harness();
    const first = await h.agent.runDue();
    expect(first).toHaveLength(1);
    expect(first[0].status).toBe("ok");
    h.clock.now += 16 * 60_000;
    const second = await h.agent.runDue();
    expect(second).toHaveLength(1);
  });
});
