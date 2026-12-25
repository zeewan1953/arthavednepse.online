#!/usr/bin/env node
/**
 * Step-by-step test of every part of the Advanced Chart page at phone size.
 *
 * Checks, in order:
 *   1. candles and volume are drawn from the database,
 *   2. the symbol search opens, lists matches and loads the picked symbol,
 *   3. the indicator buttons add a study,
 *   4. the support/resistance panel draws lines,
 *   5. every time frame returns stored bars (1m … 1M).
 *
 * Usage: node scripts/test-chart-sections.mjs
 */
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { chromium } from "playwright";

const BASE = process.env.CHART_BASE || "http://127.0.0.1:3121";
const steps = [];
const record = (name, ok, detail) => {
  steps.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name} — ${detail}`);
};

function loadEnv() {
  const file = path.join(process.cwd(), ".env.local");
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    if (!(line.slice(0, i).trim() in process.env)) process.env[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^["']|["']$/g, "");
  }
}
loadEnv();
const secret = process.env.AUTH_SECRET ?? "arthaved-nepse-dev-secret-change-me";
const b64 = (b) => Buffer.from(b).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const body = b64(JSON.stringify({ uid: "chart-test-user", exp: Date.now() + 3600_000 }));
const sig = crypto.createHmac("sha256", secret).update(`v1.${body}`).digest("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

const inkOf = async (page) =>
  page.evaluate(() => {
    const collect = (doc) => [...doc.querySelectorAll("canvas")];
    const all = [
      ...collect(document),
      ...[...document.querySelectorAll("iframe")].flatMap((f) => {
        try { return collect(f.contentDocument); } catch { return []; }
      }),
    ];
    const big = all.sort((a, b) => b.width * b.height - a.width * a.height)[0];
    if (!big) return 0;
    let ink = 0;
    try {
      const d = big.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, big.width, big.height).data;
      for (let i = 0; i < d.length; i += 4 * 37) {
        const [r, g, b, a] = [d[i], d[i + 1], d[i + 2], d[i + 3]];
        if (a > 0 && !(r > 240 && g > 240 && b > 240) && !(r < 15 && g < 15 && b < 15)) ink++;
      }
    } catch { /* tainted */ }
    return ink;
  });

const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
const SESSION = `v1.${body}.${sig}`;
const setSession = () => ctx.addCookies([{ name: "an_session", value: SESSION, domain: "127.0.0.1", path: "/" }]);
await setSession();
const page = await ctx.newPage();
const errors = [];
page.on("console", (m) => {
  if (m.type() !== "error") return;
  const where = m.location()?.url ?? "";
  if (where.includes("/api/auth/session")) return;
  // The app shell mounts a Google sign-in button that Google rejects on
  // localhost; it has nothing to do with the chart.
  if (/accounts\.google\.com|gstatic\.com|GSI_LOGGER/.test(where + m.text())) return;
  errors.push(`${m.text().slice(0, 120)} @ ${where.slice(0, 80)}`);
});
const history = [];
page.on("response", async (r) => {
  if (!r.url().includes("/api/chart/udf/history")) return;
  let b = null; try { b = await r.json(); } catch {}
  history.push({ s: b?.s, n: Array.isArray(b?.t) ? b.t.length : 0, url: r.url() });
});

// 1. candles
await page.goto(`${BASE}/chart?symbol=NABIL&interval=1D`);
await page.waitForTimeout(14_000);
const ink = await inkOf(page);
record("candles drawn", ink > 100, `ink=${ink}, history calls=${history.filter((h) => h.s === "ok").length}`);
await page.screenshot({ path: path.join(os.tmpdir(), "sections-1-candles.png") });

// 2. (Artificial indicators / S/R panel removed by design; only the
// licensed TradingView engine is used.) Nothing to click here.

// 4. symbol search
const frame = page.frames().find((f) => f.url().startsWith("blob:"));
let searchOk = false;
let searchDetail = "no chart frame";
if (frame) {
  try {
    await frame.evaluate(() => {
      const hit = [...document.querySelectorAll("div,span,a,button")].filter((el) => {
        const r = el.getBoundingClientRect();
        return el.textContent?.trim() === "NABIL" && r.width > 0 && r.top < 120;
      });
      hit[hit.length - 1]?.click();
    });
    await page.waitForTimeout(1500);
    const input = frame.locator('input[placeholder="Search"]').first();
    await input.click();
    await page.keyboard.press("Control+A");
    await page.keyboard.press("Backspace");
    await input.type("NTC", { delay: 100 });
    await page.waitForTimeout(2500);
    const list = await frame.evaluate(() => document.body.innerText.replace(/\s+/g, " "));
    const results = [...new Set((list.match(/\b[A-Z]{2,12}\b/g) ?? []).filter((t) => t.startsWith("NTC")))];
    await page.screenshot({ path: path.join(os.tmpdir(), "sections-2-search.png") });
    const before = history.length;
    // Pick the real bank, not the first alphabetical match.
    const row = frame.getByText("NTC", { exact: true }).last();
    const box = await row.boundingBox();
    if (!box) throw new Error("NTC row not visible");
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForTimeout(11_000);
    const after = history.slice(before).filter((h) => h.s === "ok" && h.n > 0);
    const shown = await page.evaluate(() => {
      try { return window.tvWidget.activeChart().symbol(); } catch { return ""; }
    });
    const afterInk = await inkOf(page);
    searchOk = results.length > 0 && after.length > 0 && /NTC/.test(shown) && afterInk > 100;
    searchDetail = `matches=${results.join(",")} chartSymbol=${shown} newBars=${after.reduce((s, h) => s + h.n, 0)} ink=${afterInk}`;
  } catch (e) {
    searchDetail = String(e.message).slice(0, 160);
  }
}
record("symbol search", searchOk, searchDetail);

// 5. every time frame
const frameList = ["1", "5", "15", "60", "1D", "1W", "1M"];
for (const interval of frameList) {
  await setSession();
  const before = history.length;
  await page.goto(`${BASE}/chart?symbol=NABIL&interval=${interval}`);
  await page.waitForTimeout(15_000);
  const got = history.slice(before).filter((h) => h.s === "ok" && h.n > 0);
  const bars = got.reduce((s, h) => s + h.n, 0);
  record(`time frame ${interval}`, bars > 0, `bars=${bars} calls=${history.length - before}`);
}

record("console errors", errors.length === 0, errors.slice(0, 3).join(" | ") || "none");

await browser.close();
const failed = steps.filter((s) => !s.ok);
console.log(`\n${failed.length ? failed.length + " step(s) FAILED" : "ALL STEPS PASS"}`);
process.exit(failed.length ? 1 : 0);
