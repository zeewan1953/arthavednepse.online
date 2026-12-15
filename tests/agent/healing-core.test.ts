import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { appendAudit, readAudit, verifyAudit } from "@/lib/agent/healing/audit";
import { diagnoseFailure } from "@/lib/agent/healing/diagnose";
import { computeFingerprint, diffFingerprints } from "@/lib/agent/healing/fingerprint";
import { reliabilityFor } from "@/lib/agent/healing/reliability";
import { emptyState } from "@/lib/agent/jobs";
import { validateDefinition } from "@/lib/agent/registry";

const NOW = new Date("2026-12-14T18:00:00+05:45").getTime();

let dir = "";

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "agent-heal-"));
});

afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

const TABLE = (headers: string[]) =>
  `<table><tr>${headers.map((h) => `<th>${h}</th>`).join("")}</tr><tr>${headers.map(() => "<td>1</td>").join("")}</tr></table>`;

describe("fingerprints", () => {
  it("is stable for the same structure", () => {
    const a = computeFingerprint({ body: TABLE(["Symbol", "Close", "Volume"]) });
    const b = computeFingerprint({ body: TABLE(["Volume", "Close", "Symbol"]) });
    expect(a.hash).toBe(b.hash);
    expect(a.kind).toBe("html-table");
  });

  it("detects added and removed columns", () => {
    const before = computeFingerprint({ body: TABLE(["Symbol", "Close", "Volume"]) });
    const after = computeFingerprint({ body: TABLE(["Symbol", "LTP", "Volume", "Turnover"]) });
    const diff = diffFingerprints(before, after);
    expect(diff.changed).toBe(true);
    expect(diff.headersAdded).toContain("LTP");
    expect(diff.headersRemoved).toContain("Close");
    expect(diff.notes.join(" ")).toContain("new columns");
  });

  it("detects a JSON shape change and a page type change", () => {
    const before = computeFingerprint({ body: JSON.stringify({ data: { rows: [{ symbol: "NABIL", close: 1 }] } }) });
    const after = computeFingerprint({ body: JSON.stringify({ payload: { items: [{ ticker: "NABIL", ltp: 1 }] } }) });
    const diff = diffFingerprints(before, after);
    expect(before.kind).toBe("json-api");
    expect(diff.recordPathChanged).toBe(true);
    expect(diff.fieldsRemoved).toContain("close");

    const table = computeFingerprint({ body: TABLE(["Symbol", "Close"]) });
    expect(diffFingerprints(before, table).kindChanged).toBe(true);
  });

  it("reports no change for identical pages", () => {
    const a = computeFingerprint({ body: TABLE(["Symbol", "Close"]) });
    expect(diffFingerprints(a, a).changed).toBe(false);
    expect(diffFingerprints(a, a).notes).toContain("structure is unchanged");
  });
});

describe("diagnosis", () => {
  it("classifies access walls as not healable", () => {
    for (const input of [
      { error: "CAPTCHA present", errorKind: "blocked" },
      { error: "robots.txt disallows this path", errorKind: "robots" },
      { error: "login required", errorKind: "blocked" },
    ]) {
      const d = diagnoseFailure(input);
      expect(d.category).toBe("access-restricted");
      expect(d.healable).toBe(false);
      expect(d.suggestions.join(" ")).toContain("Do not bypass");
    }
  });

  it("classifies downtime, layout, selector, schema and missing data", () => {
    expect(diagnoseFailure({ error: "request timed out", errorKind: "timeout" }).category).toBe("source-down");
    expect(diagnoseFailure({ error: "HTTP 500", errorKind: "http" }).category).toBe("source-down");
    expect(diagnoseFailure({ error: "field mapping is uncertain (close)", errorKind: "mapping-required" }).category).toBe("layout-change");
    expect(diagnoseFailure({ error: "table 0 is missing or empty", errorKind: "invalid-response" }).category).toBe("selector-broken");
    expect(diagnoseFailure({ error: 'recordPath "data.rows" is not an array' }).category).toBe("schema-change");
    expect(diagnoseFailure({ error: "record array is empty" }).category).toBe("data-missing");
    expect(diagnoseFailure({ error: "something odd" }).category).toBe("unknown");
  });

  it("proposes other table indexes and never the current one", () => {
    const d = diagnoseFailure({ error: "table 1 is missing or empty", source: { tableIndex: 1 } });
    expect(d.healable).toBe(true);
    const values = d.actions.filter((a) => a.kind === "table-index").map((a) => (a as { value: number }).value);
    expect(values).not.toContain(1);
    expect(values.length).toBeGreaterThan(0);
  });

  it("does not claim a fix for missing data", () => {
    const d = diagnoseFailure({ error: "record array is empty" });
    expect(d.healable).toBe(false);
    expect(d.suggestions.join(" ")).toContain("Do not fill missing values");
  });
});

describe("reliability", () => {
  const source = validateDefinition({
    id: "src-aa",
    name: "A",
    url: "https://example.com/a",
    method: "json-api",
    datasets: ["daily-bars"],
    schedule: { kind: "interval", minutes: 15 },
    rateLimit: { minIntervalMs: 60000, maxPerHour: 10 },
  });

  it("scores a fresh, successful source as good", () => {
    const state = { ...emptyState("src-aa"), status: "ok" as const, lastSuccessAt: NOW - 60_000, availability: { ok: true, status: 200, latencyMs: 50, checkedAt: NOW } };
    const r = reliabilityFor(source, state, NOW);
    expect(r.score).toBe(100);
    expect(r.level).toBe("good");
  });

  it("lowers the score for failures, age and bad availability", () => {
    const state = {
      ...emptyState("src-aa"),
      status: "failed" as const,
      consecutiveFailures: 3,
      lastSuccessAt: NOW - 10 * 60 * 60_000,
      availability: { ok: false, status: 0, latencyMs: 0, checkedAt: NOW },
    };
    const r = reliabilityFor(source, state, NOW);
    expect(r.score).toBeLessThan(50);
    expect(r.level).toBe("poor");
    expect(r.notes.length).toBeGreaterThanOrEqual(3);
  });

  it("scores a never-run source as watch or poor", () => {
    const r = reliabilityFor(source, undefined, NOW);
    expect(r.score).toBe(80);
    expect(r.level).toBe("good");
    expect(r.notes.join(" ")).toContain("no successful run");
  });
});

describe("audit log", () => {
  it("appends a valid hash chain", async () => {
    await appendAudit({ at: "t1", actor: "agent", action: "failure", sourceId: "s", detail: "one" }, dir);
    await appendAudit({ at: "t2", actor: "agent", action: "diagnosis", sourceId: "s", detail: "two" }, dir);
    const entries = await readAudit(dir);
    expect(entries).toHaveLength(2);
    expect(entries[1].prevHash).toBe(entries[0].hash);
    expect((await verifyAudit(dir)).ok).toBe(true);
  });

  it("detects an edited entry", async () => {
    await appendAudit({ at: "t1", actor: "agent", action: "failure", sourceId: "s", detail: "one" }, dir);
    await appendAudit({ at: "t2", actor: "agent", action: "diagnosis", sourceId: "s", detail: "two" }, dir);
    const file = path.join(dir, "healing.jsonl");
    const lines = (await fs.readFile(file, "utf-8")).trim().split("\n");
    const tampered = JSON.parse(lines[0]);
    tampered.detail = "changed";
    lines[0] = JSON.stringify(tampered);
    await fs.writeFile(file, lines.join("\n") + "\n", "utf-8");
    const check = await verifyAudit(dir);
    expect(check.ok).toBe(false);
    expect(check.brokenAt).toBe(0);
  });

  it("detects a removed line", async () => {
    await appendAudit({ at: "t1", actor: "agent", action: "failure", sourceId: "s", detail: "one" }, dir);
    await appendAudit({ at: "t2", actor: "agent", action: "diagnosis", sourceId: "s", detail: "two" }, dir);
    const file = path.join(dir, "healing.jsonl");
    const lines = (await fs.readFile(file, "utf-8")).trim().split("\n");
    await fs.writeFile(file, lines[1] + "\n", "utf-8");
    const check = await verifyAudit(dir);
    expect(check.ok).toBe(false);
    expect(check.brokenAt).toBe(0);
  });

  it("treats a missing log as an empty, valid chain", async () => {
    const check = await verifyAudit(path.join(dir, "nope"));
    expect(check.ok).toBe(true);
    expect(check.entries).toBe(0);
  });
});
