import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { resetInFlight, runRequest, readRaw, type DataRequest } from "@/lib/agent/intel/controller";
import {
  capabilityMatrix,
  pathAllowed,
  sourceById,
  sourcesFor,
} from "@/lib/agent/intel/datasets";
import { canonicalOnly, verifyBatch, verifyRecord, type CandidateRecord } from "@/lib/agent/intel/verify";

const NOW = new Date("2026-12-14T18:00:00+05:45").getTime();

let dir = "";

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "agent-intel-"));
  resetInFlight();
});

afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

function candidate(patch: Partial<CandidateRecord> = {}): CandidateRecord {
  return {
    sourceId: "merolagani",
    dataset: "daily-bars",
    symbol: "NABIL",
    tradeDate: "2026-12-14",
    fetchedAt: NOW - 60_000,
    values: { open: 500, high: 520, low: 495, close: 510, volume: 1000 },
    ...patch,
  };
}

describe("capability matrix", () => {
  it("records the five sources and their real access state", () => {
    expect(capabilityMatrix().length).toBeGreaterThan(0);
    expect(sourceById("sharehubnepal")?.robots).toBe("restricted");
    expect(sourceById("nepsealpha")?.robots).toBe("restricted");
    expect(sourceById("nepsetrading")?.robots).toBe("allow");
    expect(sourceById("merolagani")?.robots).toBe("missing");
    expect(sourceById("nepalstock")?.access).toBe("auth-required");
  });

  it("never offers a robots-restricted source for a request", () => {
    const ids = sourcesFor("daily-bars").map((s) => s.id);
    expect(ids).toContain("merolagani");
    expect(ids).not.toContain("sharehubnepal");
    expect(ids).not.toContain("nepsealpha");
  });

  it("blocks API paths on a restricted source and allows normal pages", () => {
    const sharehub = sourceById("sharehubnepal")!;
    expect(pathAllowed(sharehub, "/api/v1/company")).toBe(false);
    expect(pathAllowed(sharehub, "/company/NABIL")).toBe(true);
    const alpha = sourceById("nepsealpha")!;
    expect(pathAllowed(alpha, "/rest/v1/price")).toBe(false);
    expect(pathAllowed(alpha, "/company/nabil")).toBe(true);
  });
});

describe("field-level verification", () => {
  it("accepts a field both sources agree on, with a decision record", () => {
    const record = verifyRecord(
      "daily-bars",
      "NABIL",
      "2026-12-14",
      [
        candidate({ sourceId: "nepalstock" }),
        candidate({ sourceId: "merolagani", values: { open: 500, high: 520, low: 495, close: 510, volume: 1002 } }),
      ],
      { now: NOW },
    );
    expect(record.status).toBe("verified");
    expect(record.values.close).toBe(510);
    const close = record.decisions.find((d) => d.field === "close");
    expect(close?.sourceId).toBe("nepalstock");
    expect(close?.reason).toContain("agrees");
    expect(record.conflicts).toHaveLength(0);
  });

  it("flags a conflict and gives no value when top-tier sources disagree", () => {
    const record = verifyRecord(
      "daily-bars",
      "NABIL",
      "2026-12-14",
      [
        candidate({ sourceId: "merolagani", values: { open: 500, high: 520, low: 495, close: 510, volume: 1000 } }),
        candidate({ sourceId: "nepsetrading", values: { open: 500, high: 720, low: 495, close: 700, volume: 1000 } }),
      ],
      { now: NOW },
    );
    expect(record.status).toBe("conflict");
    expect(record.values.close).toBeUndefined();
    expect(record.conflicts.join(" ")).toContain("close");
    expect(canonicalOnly([record])).toHaveLength(0);
  });

  it("lets the higher-authority tier win across different tiers", () => {
    const record = verifyRecord(
      "daily-bars",
      "NABIL",
      "2026-12-14",
      [
        candidate({ sourceId: "nepalstock", values: { open: 500, high: 520, low: 495, close: 510, volume: 1000 } }),
        candidate({ sourceId: "nepsetrading", values: { open: 500, high: 520, low: 495, close: 515, volume: 900 } }),
      ],
      { now: NOW },
    );
    expect(record.status).toBe("verified");
    expect(record.values.close).toBe(510);
  });

  it("rejects impossible OHLC and stale rows", () => {
    const record = verifyRecord(
      "daily-bars",
      "NABIL",
      "2026-12-14",
      [
        candidate({ sourceId: "nepalstock", values: { open: 500, high: 480, low: 495, close: 510, volume: 1000 } }),
        candidate({ sourceId: "merolagani", fetchedAt: NOW - 3 * 60 * 60_000 }),
      ],
      { now: NOW, maxAgeMs: 30 * 60_000 },
    );
    expect(record.status).toBe("incomplete");
    expect(record.notes.join(" ")).toContain("high is below");
    expect(record.notes.join(" ")).toContain("stale");
    expect(record.sources).toHaveLength(2);
  });

  it("marks a missing field as incomplete, never zero", () => {
    const record = verifyRecord(
      "daily-bars",
      "NABIL",
      "2026-12-14",
      [candidate({ values: { open: 500, high: 520, low: 495, close: 510 } })],
      { now: NOW },
    );
    expect(record.status).toBe("incomplete");
    expect(record.values.volume).toBeUndefined();
    expect(record.values.volume).not.toBe(0);
  });

  it("groups candidates per symbol and date", () => {
    const rows = verifyBatch(
      "daily-bars",
      [candidate(), candidate({ symbol: "ADBL" })],
      { now: NOW },
    );
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.symbol)).toEqual(["ADBL", "NABIL"]);
  });
});

describe("controller", () => {
  const req: DataRequest = { dataset: "daily-bars", symbol: "NABIL" };

  it("runs only sources that claim the dataset", async () => {
    const seen: string[] = [];
    const result = await runRequest(req, {
      now: () => NOW,
      rawDir: dir,
      timeoutMs: 50,
      fetchSource: async (id) => {
        seen.push(id);
        return [candidate({ sourceId: id })];
      },
    });
    expect(seen.sort()).toEqual(["merolagani", "nepalstock", "nepsetrading"]);
    expect(result.status).toBe("verified");
  });

  it("de-duplicates identical requests", async () => {
    let calls = 0;
    const deps = {
      now: () => NOW,
      rawDir: dir,
      timeoutMs: 50,
      fetchSource: async (id: string) => {
        calls++;
        await new Promise((r) => setTimeout(r, 10));
        return [candidate({ sourceId: id })];
      },
    };
    const [a, b] = await Promise.all([runRequest(req, deps), runRequest(req, deps)]);
    expect(calls).toBe(3); // one source list, not twice
    expect(b.requestId).toBe(a.requestId);
    expect(b.cached).toBe(true);
  });

  it("isolates a timed-out source", async () => {
    const result = await runRequest(req, {
      now: () => NOW,
      rawDir: dir,
      timeoutMs: 30,
      fetchSource: async (id) => {
        if (id === "nepalstock") await new Promise((r) => setTimeout(r, 200));
        return [candidate({ sourceId: id })];
      },
    });
    const down = result.sources.find((s) => s.sourceId === "nepalstock");
    expect(down?.ok).toBe(false);
    expect(down?.error).toContain("timed out");
    expect(result.status).toBe("verified");
  });

  it("never writes canonical rows unless writes are allowed", async () => {
    let written: number | null = null;
    const result = await runRequest(req, {
      now: () => NOW,
      rawDir: dir,
      timeoutMs: 50,
      allowWrites: true,
      envAllowWrites: "0",
      fetchSource: async (id) => [candidate({ sourceId: id })],
      writeCanonical: async (rows) => {
        written = rows.length;
        return rows.length;
      },
    });
    expect(written).toBeNull();
    expect(result.written).toBe(0);
    expect(result.notes.join(" ")).toContain("writes are disabled");
  });

  it("passes only verified rows to the writer when writes are allowed", async () => {
    let received = 0;
    const result = await runRequest(req, {
      now: () => NOW,
      rawDir: dir,
      timeoutMs: 50,
      allowWrites: true,
      envAllowWrites: "1",
      fetchSource: async (id) =>
        id === "nepalstock"
          ? [candidate({ sourceId: id })]
          : [candidate({ sourceId: id, values: { open: 500, high: 520, low: 495, close: 900, volume: 1 } })],
      writeCanonical: async (rows) => {
        received = rows.length;
        return rows.length;
      },
    });
    expect(received).toBe(1);
    expect(result.written).toBe(1);
  });

  it("keeps raw source rows in staging", async () => {
    await runRequest(req, {
      now: () => NOW,
      rawDir: dir,
      timeoutMs: 50,
      fetchSource: async (id) => [candidate({ sourceId: id })],
    });
    const raw = await readRaw("merolagani", dir, 10);
    expect(raw.length).toBeGreaterThan(0);
    expect(raw[0].symbol).toBe("NABIL");
  });

  it("refuses an unknown dataset", async () => {
    const result = await runRequest({ dataset: "nope" as never }, {
      now: () => NOW,
      rawDir: dir,
      fetchSource: async () => [],
    });
    expect(result.status).toBe("blocked");
    expect(result.records).toHaveLength(0);
  });
});
