/**
 * Real Playwright test against the local mock market site.
 *
 * Skipped by default because it launches Chromium. Run it with:
 *   AGENT_LIVE_BROWSER=1 npx vitest run tests/agent/browser-live.test.ts
 */

import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { playwrightEngine } from "@/lib/agent/browser/client";
import { extractUrl } from "@/lib/agent/extract";
import { validateBatch } from "@/lib/agent/validate";
// @ts-expect-error - plain .mjs fixture, no type file
import { startMockSite } from "./fixtures/mock-site.mjs";

const hasPlaywright = fs.existsSync(path.join(process.cwd(), "node_modules", "playwright", "package.json"));
const live = process.env.AGENT_LIVE_BROWSER === "1" && hasPlaywright;

let site: { base: string; close: () => Promise<void> };

describe.skipIf(!live)("live browser extraction", () => {
  beforeAll(async () => {
    site = await startMockSite();
  });

  afterAll(async () => {
    await site?.close();
  });

  it("renders the JavaScript table and validates it", async () => {
    const out = await extractUrl(
      { url: `${site.base}/js`, method: "browser", dataset: "daily-bars", waitForSelector: "table" },
      { browser: playwrightEngine, timeoutMs: 30_000 },
    );
    expect(out.ok).toBe(true);
    expect(out.method).toBe("browser");
    expect(out.records.length).toBeGreaterThan(0);
    const batch = validateBatch(out.records);
    expect(batch.accepted[0].values.close).toBe(510);
    expect(batch.accepted[0].values.symbol).toBe("NABIL");
    expect(out.records[0].sourceUrl).toContain("/js");
    // eslint-disable-next-line no-console
    console.log("[live] js page rows:", out.records.length, "accepted:", batch.accepted.length);
  }, 90_000);

  it("follows the next-page link", async () => {
    const out = await extractUrl(
      {
        url: `${site.base}/paged`,
        method: "browser",
        dataset: "daily-bars",
        pagination: { nextSelector: "a.next", maxPages: 2 },
      },
      { browser: playwrightEngine, timeoutMs: 30_000 },
    );
    expect(out.ok).toBe(true);
    expect(out.records.map((r) => r.values.symbol)).toEqual(["NABIL", "ADBL"]);
    // eslint-disable-next-line no-console
    console.log("[live] paged rows:", out.records.length);
  }, 120_000);

  it("refuses a robots-disallowed path before launching the browser", async () => {
    const out = await extractUrl(
      { url: `${site.base}/private/data`, method: "browser", dataset: "daily-bars" },
      { browser: playwrightEngine, timeoutMs: 30_000 },
    );
    expect(out.ok).toBe(false);
    expect(out.errorKind).toBe("robots");
  }, 30_000);

  it("reports a 403 page as blocked", async () => {
    const out = await extractUrl(
      { url: `${site.base}/forbidden`, method: "browser", dataset: "daily-bars" },
      { browser: playwrightEngine, timeoutMs: 30_000 },
    );
    expect(out.ok).toBe(false);
    expect(out.errorKind).toBe("blocked");
  }, 60_000);

  it("reads a JSON-LD page", async () => {
    const out = await extractUrl(
      {
        url: `${site.base}/ld`,
        dataset: "daily-bars",
        mapping: { symbol: "name", tradeDate: "tradeDate", close: "offers.price" },
      },
      { browser: playwrightEngine, timeoutMs: 30_000 },
    );
    expect(out.ok).toBe(true);
    expect(out.records[0].values.close).toBe(510);
  }, 60_000);
});
