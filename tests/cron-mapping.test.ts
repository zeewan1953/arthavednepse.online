import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

describe("Cron schedule mapping", () => {
  const workerPath = path.join(process.cwd(), "worker.ts");
  const wranglerPath = path.join(process.cwd(), "wrangler.jsonc");

  it("worker.ts exists", () => {
    expect(fs.existsSync(workerPath)).toBe(true);
  });

  it("wrangler.jsonc exists", () => {
    expect(fs.existsSync(wranglerPath)).toBe(true);
  });

  it("worker.ts contains scheduled handler", () => {
    const content = fs.readFileSync(workerPath, "utf-8");
    expect(content).toContain("async scheduled");
    expect(content).toContain("runRoute");
    expect(content).toContain("cronToRoutes");
  });

  it("worker.ts maps all 5 cron schedules", () => {
    const content = fs.readFileSync(workerPath, "utf-8");
    // Verify each cron branch exists
    expect(content).toContain('startsWith("*/5")');
    expect(content).toContain('startsWith("0 13")');
    expect(content).toContain('startsWith("30 2")');
    // Default branch covers */2 and 25 9
    expect(content).toContain("live-sync");
    expect(content).toContain("intraday-accumulate");
    expect(content).toContain("daily-catchup");
  });

  it("worker.ts has structured logging", () => {
    const content = fs.readFileSync(workerPath, "utf-8");
    expect(content).toContain("console.log");
    expect(content).toContain("console.error");
    expect(content).toContain("duration");
    expect(content).toContain("scheduledAt");
  });

  it("worker.ts has overlapping execution guard", () => {
    const content = fs.readFileSync(workerPath, "utf-8");
    expect(content).toContain("running");
    expect(content).toContain("SKIPPED");
  });

  it("wrangler.jsonc has market-hour + post-close + catchup + morning cron schedules", () => {
    const content = fs.readFileSync(wranglerPath, "utf-8");
    const cron2 = content.match(/"\*\/2 5-9 \* \* 1-5"/);
    const cron5 = content.match(/"\*\/5 5-9 \* \* 1-5"/);
    const cron25 = content.match(/"25 9 \* \* 1-5"/);
    const cron0 = content.match(/"0 13 \* \* 1-5"/);
    const cron30 = content.match(/"30 2 \* \* 1-5"/);
    expect(cron2).not.toBeNull();
    expect(cron5).not.toBeNull();
    expect(cron25).not.toBeNull();
    expect(cron0).not.toBeNull();
    expect(cron30).not.toBeNull();
  });

  it("worker.ts forwards CRON_SECRET", () => {
    const content = fs.readFileSync(workerPath, "utf-8");
    expect(content).toContain("authorization");
    expect(content).toContain("Bearer");
    expect(content).toContain("CRON_SECRET");
  });

  it("worker.ts checks response status", () => {
    const content = fs.readFileSync(workerPath, "utf-8");
    expect(content).toContain("res.ok");
    expect(content).toContain("res.status");
  });
});
