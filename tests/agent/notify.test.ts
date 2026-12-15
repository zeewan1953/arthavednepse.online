import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { notifyFailure, shouldNotify, type NotifyPayload } from "@/lib/agent/notify";

const payload: NotifyPayload = {
  kind: "agent-tick",
  ok: false,
  failed: ["a"],
  stale: [],
  summary: "failed: a",
  at: "2026-12-14T12:00:00.000Z",
};

let dir = "";
let logFile = "";

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "agent-notify-"));
  logFile = path.join(dir, "notifications.log");
});

afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

describe("notifyFailure", () => {
  it("always writes the local log and skips the webhook when none is set", async () => {
    const result = await notifyFailure(payload, { minFailures: 1, logFile });
    expect(result.sent).toBe(false);
    expect(result.skipped).toContain("no webhook");
    expect(result.logged).toBe(true);
    const text = await fs.readFile(logFile, "utf-8");
    expect(text).toContain("ALERT");
    expect(text).toContain("failed: a");
  });

  it("posts to the webhook and reports success", async () => {
    let called = 0;
    const result = await notifyFailure(
      payload,
      { minFailures: 1, logFile, webhookUrl: "https://hooks.example.com/x" },
      async () => {
        called++;
      },
    );
    expect(called).toBe(1);
    expect(result.sent).toBe(true);
  });

  it("reports a webhook failure without throwing", async () => {
    const result = await notifyFailure(
      payload,
      { minFailures: 1, logFile, webhookUrl: "https://hooks.example.com/x" },
      async () => {
        throw new Error("connect timeout");
      },
    );
    expect(result.sent).toBe(false);
    expect(result.error).toContain("connect timeout");
    expect(result.logged).toBe(true);
  });

  it("still reports a result when the log file cannot be written", async () => {
    const result = await notifyFailure(payload, { minFailures: 1, logFile: path.join(dir, "nope", "deep", "x.log") }).catch(() => null);
    expect(result?.logged === true || result?.logged === false).toBe(true);
  });
});

describe("shouldNotify", () => {
  it("notifies on any failure at the threshold, or on a stale source", () => {
    expect(shouldNotify({ failed: ["a"], stale: [] }, 1)).toBe(true);
    expect(shouldNotify({ failed: ["a"], stale: [] }, 2)).toBe(false);
    expect(shouldNotify({ failed: [], stale: ["b"] }, 1)).toBe(true);
    expect(shouldNotify({ failed: [], stale: [] }, 1)).toBe(false);
  });
});
