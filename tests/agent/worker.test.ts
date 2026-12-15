import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// @ts-expect-error - plain .mjs worker, no type file
import { acquireLock, isPidAlive, readLockFile, releaseLock, tickOnce, writeHeartbeat } from "../../scripts/agent-worker.mjs";

let dir = "";
let lock = "";

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "agent-worker-"));
  lock = path.join(dir, "worker.lock");
});

afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

describe("worker lock", () => {
  it("takes a free lock and blocks a second live worker", () => {
    const first = acquireLock(lock, process.pid, "http://localhost");
    expect(first.acquired).toBe(true);
    const held = acquireLock(lock, process.pid + 1, "http://localhost");
    expect(held.acquired).toBe(false);
    expect(held.holder?.pid).toBe(process.pid);
    expect(readLockFile(lock)?.pid).toBe(process.pid);
  });

  it("takes over a stale lock from a dead process (restart recovery)", () => {
    acquireLock(lock, 999_999, "http://localhost");
    expect(isPidAlive(999_999)).toBe(false);
    const again = acquireLock(lock, process.pid, "http://localhost");
    expect(again.acquired).toBe(true);
    expect(readLockFile(lock)?.pid).toBe(process.pid);
  });

  it("releases only for the owner and tolerates a missing file", () => {
    acquireLock(lock, 12345, "http://localhost");
    releaseLock(lock, 999);
    expect(readLockFile(lock)?.pid).toBe(12345);
    releaseLock(lock, 12345);
    expect(readLockFile(lock)).toBeNull();
    releaseLock(path.join(dir, "missing.lock"), 1);
    expect(readLockFile(path.join(dir, "missing.lock"))).toBeNull();
  });
});

describe("worker heartbeat file", () => {
  it("writes a readable heartbeat atomically", async () => {
    const file = path.join(dir, "hb.json");
    writeHeartbeat(file, { pid: 1, state: "running", ticks: 2 });
    const parsed = JSON.parse(await fs.readFile(file, "utf-8"));
    expect(parsed.ticks).toBe(2);
  });
});

describe("tickOnce", () => {
  const config = { baseUrl: "http://127.0.0.1:3121", secret: "s", dryRun: true, maxRuns: 3 };

  it("sends the tick request and returns the summary", async () => {
    let url = "";
    let body: unknown = null;
    const result = await tickOnce(config, async (u: string, init: RequestInit) => {
      url = u;
      body = JSON.parse(String(init.body));
      return { ok: true, status: 200, json: async () => ({ ok: true, summary: { ran: [] } }) } as unknown as Response;
    });
    expect(url).toBe("http://127.0.0.1:3121/api/agent/tick");
    expect(body).toEqual({ dryRun: true, maxRuns: 3 });
    expect(result.ok).toBe(true);
  });

  it("treats 409 as a benign busy tick", async () => {
    const result = await tickOnce(config, async () => ({ ok: false, status: 409, json: async () => ({ busy: true }) }) as unknown as Response);
    expect(result.ok).toBe(true);
    expect(result.busy).toBe(true);
  });

  it("reports a network failure instead of throwing", async () => {
    const result = await tickOnce(config, async () => {
      throw new Error("ECONNREFUSED");
    });
    expect(result.ok).toBe(false);
    expect(result.error).toContain("ECONNREFUSED");
  });

  it("reports a server error", async () => {
    const result = await tickOnce(config, async () => ({ ok: false, status: 500, json: async () => ({ ok: false, error: "boom" }) }) as unknown as Response);
    expect(result.ok).toBe(false);
    expect(result.status).toBe(500);
  });
});
