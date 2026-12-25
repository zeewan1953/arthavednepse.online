#!/usr/bin/env node
/**
 * Browser test of the Advanced Chart page.
 *
 * Signs in with a locally minted session cookie (no account is created and no
 * database row is written), opens /chart, and reports:
 *   - the history + symbol requests the chart makes and their status,
 *   - the number of bars each history response carried,
 *   - console errors and failed requests,
 *   - a screenshot of the chart.
 *
 * Usage: node scripts/test-chart-browser.mjs [SYMBOL] [RESOLUTION]
 */
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { chromium } from "playwright";

const SYMBOL = process.argv[2] || "NABIL";
const BASE = process.env.CHART_BASE || "http://127.0.0.1:3121";

function loadEnv() {
  const file = path.join(process.cwd(), ".env.local");
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    if (!(line.slice(0, i).trim() in process.env)) {
      process.env[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^["']|["']$/g, "");
    }
  }
}
loadEnv();

/** Same format as src/lib/session-token.ts: v1.<payload>.<hmac>. */
function mintSession(uid = "chart-test-user") {
  const secret = process.env.AUTH_SECRET ?? "arthaved-nepse-dev-secret-change-me";
  const b64 = (buf) => Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const body = b64(JSON.stringify({ uid, exp: Date.now() + 60 * 60 * 1000 }));
  const sig = crypto.createHmac("sha256", secret).update(`v1.${body}`).digest("base64")
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return `v1.${body}.${sig}`;
}

const historyCalls = [];
const errors = [];
const failedRequests = [];

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
await context.addCookies([
  { name: "an_session", value: mintSession(), domain: "127.0.0.1", path: "/" },
]);
const page = await context.newPage();

page.on("console", (msg) => {
  if (msg.type() === "error") errors.push(msg.text().slice(0, 300));
});
page.on("requestfailed", (req) => {
  if (/api\/chart\/udf|charting_library|datafeed/.test(req.url())) {
    failedRequests.push(`${req.method()} ${req.url()} ${req.failure()?.errorText ?? ""}`);
  }
});
page.on("response", async (res) => {
  const url = res.url();
  if (!url.includes("/api/chart/udf/")) return;
  let body = null;
  try { body = await res.json(); } catch { /* not json */ }
  historyCalls.push({
    url: url.replace(BASE, ""),
    status: res.status(),
    s: body?.s,
    bars: Array.isArray(body?.t) ? body.t.length : undefined,
    first: Array.isArray(body?.t) && body.t.length ? new Date(body.t[0] * 1000).toISOString().slice(0, 10) : undefined,
    last: Array.isArray(body?.t) && body.t.length ? new Date(body.t[body.t.length - 1] * 1000).toISOString().slice(0, 10) : undefined,
    errmsg: body?.errmsg,
  });
});

const url = `${BASE}/chart?symbol=${encodeURIComponent(SYMBOL)}`;
console.log(`open ${url}`);
const res = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60_000 });
console.log(`page status: ${res?.status()} final url: ${page.url()}`);

// Give the widget time to resolve the symbol, load history and draw.
await page.waitForTimeout(14_000);

const probe = await page.evaluate(() => {
  const canvases = [
    ...document.querySelectorAll("canvas"),
    ...[...document.querySelectorAll("iframe")].flatMap((f) => {
      try { return [...f.contentDocument.querySelectorAll("canvas")]; } catch { return []; }
    }),
  ];
  const sizes = canvases.map((c) => ({ w: c.width, h: c.height }));
  // Count non-background pixels in the biggest canvas: a drawn chart has ink.
  let ink = 0;
  const big = canvases.sort((a, b) => b.width * b.height - a.width * a.height)[0];
  if (big) {
    try {
      const ctx = big.getContext("2d", { willReadFrequently: true });
      const data = ctx.getImageData(0, 0, big.width, big.height).data;
      for (let i = 0; i < data.length; i += 4 * 37) {
        const [r, g, b, a] = [data[i], data[i + 1], data[i + 2], data[i + 3]];
        if (a > 0 && !(r > 240 && g > 240 && b > 240) && !(r < 15 && g < 15 && b < 15)) ink++;
      }
    } catch { /* tainted canvas */ }
  }
  const bodyText = document.body.innerText;
  return {
    canvases: sizes.length,
    biggest: big ? { w: big.width, h: big.height } : null,
    ink,
    hasSymbol: bodyText.includes("NABIL") || bodyText.includes("Nabil"),
    hasNoData: /no data|invalid symbol|data feed/i.test(bodyText),
    textSample: bodyText.replace(/\s+/g, " ").slice(0, 300),
  };
});

const shot = path.join(os.tmpdir(), "chart-advanced-test.png");
await page.screenshot({ path: shot, fullPage: false });

// Scroll the chart back to an old year and check that the widget loads that
// part of the stored history from the API and draws it.
const beforeScroll = historyCalls.length;
const scrolled = await page.evaluate(() => {
  const w = window.tvWidget;
  if (!w?.activeChart) return false;
  try {
    w.activeChart().setVisibleRange({
      from: Math.floor(Date.UTC(2015, 0, 1) / 1000),
      to: Math.floor(Date.UTC(2016, 0, 1) / 1000),
    });
    return true;
  } catch {
    return false;
  }
});
await page.waitForTimeout(9000);
const oldWindowCalls = historyCalls.slice(beforeScroll);
const shotOld = path.join(os.tmpdir(), "chart-advanced-2015.png");
await page.screenshot({ path: shotOld, fullPage: false });

console.log("");
console.log(`visible range moved to 2015: ${scrolled}`);
for (const c of oldWindowCalls) {
  console.log(`  ${c.status} ${c.url} -> ${c.s ?? ""} bars=${c.bars ?? "-"} ${c.first ?? ""}..${c.last ?? ""}`);
}
console.log(`screenshot 2015: ${shotOld}`);
if (oldWindowCalls.some((c) => c.s === "ok" && (c.bars ?? 0) > 0 && (c.first ?? "9999") < "2016-01-01")) {
  console.log("RESULT old-window: PASS - the chart fetched and drew pre-2016 stored bars");
} else {
  console.log("RESULT old-window: FAIL - no pre-2016 bars were fetched");
}

await browser.close();

console.log("");
console.log("chart API calls:");
for (const c of historyCalls) {
  console.log(`  ${c.status} ${c.url} -> ${c.s ?? ""} bars=${c.bars ?? "-"} ${c.first ?? ""}..${c.last ?? ""} ${c.errmsg ?? ""}`);
}
console.log("");
console.log("page probe:", probe);
console.log(`console errors: ${errors.length}`);
for (const e of errors.slice(0, 8)) console.log("  " + e);
console.log(`failed requests: ${failedRequests.length}`);
for (const f of failedRequests.slice(0, 8)) console.log("  " + f);
console.log(`screenshot: ${shot}`);

const okHistory = historyCalls.filter((c) => c.s === "ok" && (c.bars ?? 0) > 0);
if (!okHistory.length) console.log("RESULT: FAIL - the chart loaded no bars from the API");
else if (probe.ink < 50) console.log("RESULT: FAIL - the chart canvas looks empty");
else if (probe.hasNoData) console.log("RESULT: WARN - the page shows a no-data message");
else console.log("RESULT: PASS - the chart requested history and drew a canvas");
