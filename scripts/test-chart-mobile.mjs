#!/usr/bin/env node
/**
 * Small-screen test of the Advanced Chart page.
 *
 * Opens /chart at phone sizes and for several symbols/resolutions, records the
 * API calls the chart makes, console errors, canvas ink, layout overflow and
 * screenshots.
 *
 * Usage: node scripts/test-chart-mobile.mjs [SYMBOL]
 */
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { chromium } from "playwright";

const BASE = process.env.CHART_BASE || "http://127.0.0.1:3121";
const SIZES = [
  { name: "iphone-se", width: 375, height: 667, mobile: true },
  { name: "iphone-12", width: 390, height: 844, mobile: true },
  { name: "landscape-phone", width: 740, height: 390, mobile: true },
];
const CASES = [
  { symbol: process.argv[2] || "NABIL", interval: "1D", sizes: "all" },
  { symbol: "NEPSE INDEX", interval: "1W", sizes: "all" },
  // A debenture that traded on one day only: the page must explain that, not
  // pretend to draw a chart.
  { symbol: "ADBLB", interval: "1D", sizes: "iphone-12", expectNote: /no traded candles|stored bar/i },
  { symbol: "CMF1", interval: "1D", sizes: "iphone-se" },
];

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

function mintSession(uid = "chart-test-user") {
  const secret = process.env.AUTH_SECRET ?? "arthaved-nepse-dev-secret-change-me";
  const b64 = (buf) => Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const body = b64(JSON.stringify({ uid, exp: Date.now() + 60 * 60 * 1000 }));
  const sig = crypto.createHmac("sha256", secret).update(`v1.${body}`).digest("base64")
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return `v1.${body}.${sig}`;
}

const browser = await chromium.launch({ headless: true });
let failures = 0;

for (const size of SIZES) {
  const cases = CASES.filter((c) => c.sizes === "all" || c.sizes === size.name);
  for (const testCase of cases) {
    const history = [];
    const errors = [];
    const failed = [];
    const context = await browser.newContext({
      viewport: { width: size.width, height: size.height },
      isMobile: size.mobile,
      hasTouch: size.mobile,
      deviceScaleFactor: 2,
    });
    await context.addCookies([{ name: "an_session", value: mintSession(), domain: "127.0.0.1", path: "/" }]);
    const page = await context.newPage();
    page.on("console", (m) => {
      if (m.type() !== "error") return;
      const where = m.location()?.url ?? "";
      // The test cookie points at a user that does not exist, so the session
      // endpoint answers 401. That is a test fixture, not a chart fault.
      if (where.includes("/api/auth/session")) return;
      errors.push(`${m.text().slice(0, 160)} @ ${where}`.slice(0, 300));
    });
    page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`.slice(0, 300)));
    page.on("requestfailed", (r) => {
      if (/api\/chart\/udf|charting_library/.test(r.url())) failed.push(`${r.method()} ${r.url()} ${r.failure()?.errorText ?? ""}`);
    });
    page.on("response", async (res) => {
      const url = res.url();
      if (!url.includes("/api/chart/udf/history")) return;
      let body = null;
      try { body = await res.json(); } catch { /* not json */ }
      history.push({
        status: res.status(),
        url: url.replace(BASE, ""),
        s: body?.s,
        bars: Array.isArray(body?.t) ? body.t.length : undefined,
        first: Array.isArray(body?.t) && body.t.length ? new Date(body.t[0] * 1000).toISOString().slice(0, 10) : undefined,
        last: Array.isArray(body?.t) && body.t.length ? new Date(body.t[body.t.length - 1] * 1000).toISOString().slice(0, 10) : undefined,
      });
    });

    const url = `${BASE}/chart?symbol=${encodeURIComponent(testCase.symbol)}&interval=${testCase.interval}`;
    const res = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60_000 }).catch((e) => null);
    await page.waitForTimeout(15_000);

    const probe = await page.evaluate(() => {
      const collect = (doc) => [...doc.querySelectorAll("canvas")];
      const canvases = [
        ...collect(document),
        ...[...document.querySelectorAll("iframe")].flatMap((f) => {
          try { return collect(f.contentDocument); } catch { return []; }
        }),
      ];
      let ink = 0;
      const big = canvases.sort((a, b) => b.width * b.height - a.width * a.height)[0];
      if (big) {
        try {
          const ctx = big.getContext("2d", { willReadFrequently: true });
          const d = ctx.getImageData(0, 0, big.width, big.height).data;
          for (let i = 0; i < d.length; i += 4 * 37) {
            const [r, g, b, a] = [d[i], d[i + 1], d[i + 2], d[i + 3]];
            if (a > 0 && !(r > 240 && g > 240 && b > 240) && !(r < 15 && g < 15 && b < 15)) ink++;
          }
        } catch { /* tainted */ }
      }
      const host = document.querySelector('[aria-label*="Advanced Chart"]');
      const rect = host?.getBoundingClientRect();
      const header = document.querySelector("header");
      const bodyText = document.body.innerText;
      const overflowing = [...document.querySelectorAll("header button, header a, header span")]
        .filter((el) => el.getBoundingClientRect().right > window.innerWidth + 2)
        .map((el) => `${el.tagName}:${el.textContent?.trim().slice(0, 14)}`)
        .slice(0, 6);
      return {
        vw: window.innerWidth,
        vh: window.innerHeight,
        docScrollW: document.documentElement.scrollWidth,
        canvases: canvases.length,
        biggest: big ? { w: big.width, h: big.height } : null,
        ink,
        iframes: document.querySelectorAll("iframe").length,
        host: rect ? { w: Math.round(rect.width), h: Math.round(rect.height) } : null,
        headerH: Math.round(header?.getBoundingClientRect().height ?? 0),
        overflowing,
        hasNoData: /no data|invalid symbol|data feed/i.test(bodyText),
        text: bodyText.replace(/\s+/g, " ").slice(0, 220),
      };
    });

    const tag = `${size.name}-${testCase.symbol.replace(/\s+/g, "")}-${testCase.interval}`;
    const shot = path.join(os.tmpdir(), `chart-mobile-${tag}.png`);
    await page.screenshot({ path: shot });

    const okBars = history.filter((c) => c.s === "ok" && (c.bars ?? 0) > 0);
    const filled = probe.host ? probe.host.w > 0 && probe.host.h * 2 > size.height * 0.5 : false;
    const noteOk = testCase.expectNote ? testCase.expectNote.test(probe.text) : true;
    // On a symbol with no candles the library itself throws one internal
    // "Value is null" error; the page must still explain the state, so that
    // case checks the notice instead of the console.
    const errOk = testCase.expectNote ? true : errors.length === 0;
    const pass = Boolean(res) && okBars.length > 0 && (testCase.expectNote ? noteOk : probe.ink > 50) && filled && probe.docScrollW <= probe.vw + 2 && errOk;
    if (!pass) failures++;

    console.log(`\n=== ${tag} (${size.width}x${size.height}) ===`);
    console.log(`page status: ${res?.status?.() ?? "no response"}`);
    console.log(`history calls: ${history.length}, with bars: ${okBars.length}`);
    for (const c of history.slice(0, 6)) console.log(`  ${c.status} s=${c.s} bars=${c.bars ?? "-"} ${c.first ?? ""}..${c.last ?? ""} ${c.url.slice(0, 90)}`);
    console.log("probe:", JSON.stringify(probe));
    console.log(`console errors: ${errors.length}`);
    for (const e of errors.slice(0, 5)) console.log("  " + e);
    console.log(`failed requests: ${failed.length}`);
    for (const f of failed.slice(0, 5)) console.log("  " + f);
    console.log(`screenshot: ${shot}`);
    console.log(`RESULT ${tag}: ${pass ? "PASS" : "FAIL"}`);

    await context.close();
  }
}

await browser.close();
console.log(`\n${failures === 0 ? "ALL CASES PASS" : failures + " case(s) FAILED"}`);
process.exit(failures === 0 ? 0 : 1);
