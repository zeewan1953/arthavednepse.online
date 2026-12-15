import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { readAudit } from "@/lib/agent/healing/audit";
import { handleExtractionFailure } from "@/lib/agent/healing/heal";
import { testStrategy } from "@/lib/agent/healing/sandbox";
import {
  activateStrategy,
  activeStrategy,
  approveStrategy,
  disableStrategy,
  mergeStrategyConfig,
  proposeStrategy,
  readStore,
  recordTest,
  rejectStrategy,
  rollbackStrategy,
  StrategyError,
  validateConfig,
} from "@/lib/agent/healing/strategies";
import { validateDefinition } from "@/lib/agent/registry";
import type { ExtractedRecord, ExtractionResult, SourceDefinition } from "@/lib/agent/types";

const NOW = new Date("2026-12-14T18:00:00+05:45").getTime();
const PASS = { passed: true, checkedAt: new Date(NOW).toISOString(), records: 1, accepted: 1, rejected: 0 };

let dir = "";
let auditDir = "";

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "agent-strat-"));
  auditDir = path.join(dir, "audit");
});

afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

const source: SourceDefinition = validateDefinition({
  id: "src-aa",
  name: "A",
  url: "https://example.com/a",
  method: "html",
  datasets: ["daily-bars"],
  schedule: { kind: "interval", minutes: 15 },
  rateLimit: { minIntervalMs: 60000, maxPerHour: 10 },
});

const RECORD: ExtractedRecord = {
  key: "NABIL:2026-12-11",
  dataset: "daily-bars",
  sourceUrl: "https://example.com/a",
  values: { symbol: "NABIL", tradeDate: "2026-12-11", open: 500, high: 520, low: 495, close: 510, volume: 1000 },
};

function extraction(records: ExtractedRecord[]): ExtractionResult {
  return { method: "html", sourceUrl: "https://example.com/a", fetchedAt: new Date(NOW).toISOString(), records };
}

describe("strategy config validation", () => {
  it("accepts known keys and rejects unknown or empty configs", () => {
    expect(validateConfig({ tableIndex: 1 }).tableIndex).toBe(1);
    expect(validateConfig({ recordPath: null }).recordPath).toBeNull();
    expect(validateConfig({ mapping: { close: "LTP" } }).mapping).toEqual({ close: "LTP" });
    expect(() => validateConfig({ selector: "table" })).toThrow(StrategyError);
    expect(() => validateConfig({})).toThrow(StrategyError);
    expect(() => validateConfig({ tableIndex: -1 })).toThrow(StrategyError);
    expect(() => validateConfig({ mapping: { close: 5 } })).toThrow(StrategyError);
    expect(() => validateConfig({ pagination: { nextSelector: "", maxPages: 2 } })).toThrow(StrategyError);
  });
});

describe("strategy lifecycle", () => {
  it("versions proposals and never activates without approval", async () => {
    const a = await proposeStrategy({ sourceId: source.id, config: { tableIndex: 1 }, reason: "r", diagnosis: "selector-broken", createdBy: "agent" }, dir);
    const b = await proposeStrategy({ sourceId: source.id, config: { tableIndex: 2 }, reason: "r", diagnosis: "selector-broken", createdBy: "agent" }, dir);
    expect(a.version).toBe(1);
    expect(b.version).toBe(2);
    expect(a.status).toBe("proposed");
    await expect(activateStrategy(source.id, a.id, dir)).rejects.toThrow("approved");
  });

  it("needs a passed test before approval", async () => {
    const s = await proposeStrategy({ sourceId: source.id, config: { tableIndex: 1 }, reason: "r", diagnosis: "d", createdBy: "agent" }, dir);
    await expect(approveStrategy(source.id, s.id, dir)).rejects.toThrow("sandbox");
    await recordTest(source.id, s.id, { ...PASS, passed: false, accepted: 0, error: "no rows" }, dir);
    await expect(approveStrategy(source.id, s.id, dir)).rejects.toThrow("sandbox");
    await recordTest(source.id, s.id, PASS, dir);
    const approved = await approveStrategy(source.id, s.id, dir);
    expect(approved.status).toBe("approved");
  });

  it("activates an approved strategy and keeps the old one approved", async () => {
    const a = await proposeStrategy({ sourceId: source.id, config: { tableIndex: 1 }, reason: "r", diagnosis: "d", createdBy: "agent" }, dir);
    await recordTest(source.id, a.id, PASS, dir);
    await approveStrategy(source.id, a.id, dir);
    await activateStrategy(source.id, a.id, dir);

    const b = await proposeStrategy({ sourceId: source.id, config: { tableIndex: 2 }, reason: "r", diagnosis: "d", createdBy: "agent" }, dir);
    await recordTest(source.id, b.id, PASS, dir);
    await approveStrategy(source.id, b.id, dir);
    await activateStrategy(source.id, b.id, dir);

    const store = await readStore(source.id, dir);
    expect(store.activeId).toBe(b.id);
    expect(store.strategies.find((s) => s.id === a.id)?.status).toBe("approved");
    expect((await activeStrategy(source.id, dir))?.id).toBe(b.id);
  });

  it("rejects, disables and refuses to approve a rejected strategy", async () => {
    const s = await proposeStrategy({ sourceId: source.id, config: { tableIndex: 1 }, reason: "r", diagnosis: "d", createdBy: "agent" }, dir);
    await recordTest(source.id, s.id, PASS, dir);
    await rejectStrategy(source.id, s.id, "not needed", dir);
    await expect(approveStrategy(source.id, s.id, dir)).rejects.toThrow("rejected");

    const t = await proposeStrategy({ sourceId: source.id, config: { tableIndex: 2 }, reason: "r", diagnosis: "d", createdBy: "agent" }, dir);
    await recordTest(source.id, t.id, PASS, dir);
    await approveStrategy(source.id, t.id, dir);
    await activateStrategy(source.id, t.id, dir);
    await disableStrategy(source.id, t.id, dir);
    expect((await readStore(source.id, dir)).activeId).toBeNull();
  });

  it("rolls back to the newest known-good strategy", async () => {
    const a = await proposeStrategy({ sourceId: source.id, config: { tableIndex: 1 }, reason: "r", diagnosis: "d", createdBy: "agent" }, dir);
    await recordTest(source.id, a.id, PASS, dir);
    await approveStrategy(source.id, a.id, dir);
    await activateStrategy(source.id, a.id, dir);

    const b = await proposeStrategy({ sourceId: source.id, config: { tableIndex: 2 }, reason: "r", diagnosis: "d", createdBy: "agent" }, dir);
    await recordTest(source.id, b.id, PASS, dir);
    await approveStrategy(source.id, b.id, dir);
    await activateStrategy(source.id, b.id, dir);

    const result = await rollbackStrategy(source.id, b.id, dir);
    expect(result.restored?.id).toBe(a.id);
    expect(result.failed.status).toBe("failed");
    expect((await activeStrategy(source.id, dir))?.id).toBe(a.id);
  });

  it("rolls back to nothing when no good strategy exists", async () => {
    const s = await proposeStrategy({ sourceId: source.id, config: { tableIndex: 1 }, reason: "r", diagnosis: "d", createdBy: "agent" }, dir);
    const result = await rollbackStrategy(source.id, s.id, dir);
    expect(result.restored).toBeNull();
    expect((await readStore(source.id, dir)).activeId).toBeNull();
  });

  it("merges an active config without touching the registry source", () => {
    const merged = mergeStrategyConfig(source, { tableIndex: 2, mapping: { close: "LTP" }, recordPath: null });
    expect(merged.tableIndex).toBe(2);
    expect(merged.mapping).toEqual({ close: "LTP" });
    expect(merged.recordPath).toBeUndefined();
    expect(source.tableIndex).toBeUndefined();
  });
});

describe("sandbox", () => {
  it("passes a strategy that returns valid rows", async () => {
    const test = await testStrategy(source, { tableIndex: 1 }, { extract: async () => extraction([RECORD]), now: () => NOW });
    expect(test.passed).toBe(true);
    expect(test.accepted).toBe(1);
  });

  it("fails when every row is invalid", async () => {
    const bad = { ...RECORD, values: { ...RECORD.values, close: 0 } };
    const test = await testStrategy(source, { tableIndex: 1 }, { extract: async () => extraction([bad]), now: () => NOW });
    expect(test.passed).toBe(false);
    expect(test.error).toContain("no row passed");
  });

  it("fails when the extractor throws", async () => {
    const test = await testStrategy(source, { tableIndex: 1 }, {
      extract: async () => {
        throw new Error("page blocked");
      },
      now: () => NOW,
    });
    expect(test.passed).toBe(false);
    expect(test.error).toContain("page blocked");
  });
});

describe("healing orchestration", () => {
  const deps = (test: (config: { tableIndex?: number }) => boolean, notifyOk = true) => ({
    now: () => NOW,
    strategiesDir: dir,
    auditDir,
    test: async (_s: SourceDefinition, config: { tableIndex?: number }) => ({
      ...PASS,
      passed: test(config),
      accepted: test(config) ? 1 : 0,
      error: test(config) ? undefined : "no rows",
    }),
    notify: async () => notifyOk,
  });

  it("proposes a tested alternative after a broken selector", async () => {
    const result = await handleExtractionFailure(source, "table 0 is missing or empty", "invalid-response", deps((c) => c.tableIndex === 1));
    expect(result.diagnosis.category).toBe("selector-broken");
    expect(result.proposals).toHaveLength(1);
    expect(result.proposals[0].status).toBe("proposed");
    expect(result.proposals[0].test?.passed).toBe(true);
    expect(result.notified).toBe(true);

    const audit = await readAudit(auditDir);
    const actions = audit.map((a) => a.action);
    expect(actions).toContain("failure");
    expect(actions).toContain("diagnosis");
    expect(actions).toContain("sandbox");
    expect(actions).toContain("proposal");
  });

  it("never proposes anything for an access wall", async () => {
    const result = await handleExtractionFailure(source, "CAPTCHA present", "blocked", deps(() => true));
    expect(result.diagnosis.category).toBe("access-restricted");
    expect(result.proposals).toHaveLength(0);
    const audit = await readAudit(auditDir);
    expect(audit.some((a) => a.action === "no-action")).toBe(true);
  });

  it("keeps a proposal out when the sandbox fails", async () => {
    const result = await handleExtractionFailure(source, "table 0 is missing or empty", "invalid-response", deps(() => false));
    expect(result.proposals).toHaveLength(0);
    expect(result.notes.join(" ")).toContain("sandbox");
    expect((await readStore(source.id, dir)).strategies).toHaveLength(0);
  });

  it("does not propose for missing data", async () => {
    const result = await handleExtractionFailure(source, "record array is empty", "invalid-response", deps(() => true));
    expect(result.diagnosis.category).toBe("data-missing");
    expect(result.proposals).toHaveLength(0);
  });

  it("rolls back an active strategy after two failures", async () => {
    const a = await proposeStrategy({ sourceId: source.id, config: { tableIndex: 1 }, reason: "r", diagnosis: "d", createdBy: "agent" }, dir);
    await recordTest(source.id, a.id, PASS, dir);
    await approveStrategy(source.id, a.id, dir);
    await activateStrategy(source.id, a.id, dir);

    const b = await proposeStrategy({ sourceId: source.id, config: { tableIndex: 2 }, reason: "r", diagnosis: "d", createdBy: "agent" }, dir);
    await recordTest(source.id, b.id, PASS, dir);
    await approveStrategy(source.id, b.id, dir);
    await activateStrategy(source.id, b.id, dir);

    const first = await handleExtractionFailure(source, "unexpected page", undefined, deps(() => false));
    expect(first.rolledBack).toBeNull();
    const second = await handleExtractionFailure(source, "unexpected page", undefined, deps(() => false));
    expect(second.rolledBack?.id).toBe(a.id);
    expect((await activeStrategy(source.id, dir))?.id).toBe(a.id);
    const audit = await readAudit(auditDir);
    expect(audit.some((e) => e.action === "rollback")).toBe(true);
  });

  it("survives a failing notifier", async () => {
    const result = await handleExtractionFailure(source, "CAPTCHA present", "blocked", {
      ...deps(() => true),
      notify: async () => {
        throw new Error("webhook down");
      },
    });
    expect(result.notified).toBe(false);
    expect(result.proposals).toHaveLength(0);
  });
});
