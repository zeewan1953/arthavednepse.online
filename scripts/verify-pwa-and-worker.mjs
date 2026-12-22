/**
 * Functional proof for Phase 14: service worker caching and the analysis
 * Web Worker. Runs against a production build (next start).
 *
 *   node scripts/verify-pwa-and-worker.mjs http://127.0.0.1:58082
 */
import { chromium } from "playwright";

const base = process.argv[2] || "http://127.0.0.1:58082";
const USER = "041008";
const PASS = "1953";
const out = { base };

const browser = await chromium.launch();
try {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await context.newPage();
  const swResponses = [];
  page.on("response", (res) => {
    if (res.fromServiceWorker()) swResponses.push(new URL(res.url()).pathname);
  });
  const workers = [];
  page.on("worker", (w) => workers.push(w.url()));

  await page.goto(base + "/login", { waitUntil: "domcontentloaded" });
  await page.fill('input[placeholder="you@example.com"]', USER);
  await page.fill('input[type="password"]', PASS);
  await page.keyboard.press("Enter");
  await page.waitForURL((u) => !u.pathname.includes("/login"), { timeout: 30_000 });
  await page.waitForTimeout(4000);

  out.registration = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    return {
      registered: !!reg,
      scope: reg?.scope ?? null,
      active: !!reg?.active,
      scriptURL: reg?.active?.scriptURL ?? null,
    };
  });

  out.visited = page.url();

  // Second visit: the worker must now serve hashed static assets.
  await page.reload({ waitUntil: "load" });
  await page.waitForTimeout(3000);
  out.controlledAfterReload = await page.evaluate(() => !!navigator.serviceWorker.controller);
  out.servedByServiceWorker = [...new Set(swResponses)].slice(0, 15);
  out.servedCount = swResponses.length;
  out.apiServedByServiceWorker = swResponses.filter((p) => p.startsWith("/api/")).length;

  out.caches = await page.evaluate(async () => {
    const names = await caches.keys();
    const result = {};
    for (const name of names) {
      const keys = await (await caches.open(name)).keys();
      result[name] = { count: keys.length, sample: keys.slice(0, 6).map((r) => new URL(r.url).pathname) };
    }
    return result;
  });

  out.apiCached = await page.evaluate(async () => {
    let api = 0;
    for (const name of await caches.keys()) {
      const keys = await (await caches.open(name)).keys();
      api += keys.filter((r) => new URL(r.url).pathname.startsWith("/api/")).length;
    }
    return api;
  });

  // Web Worker: open a real symbol page and look for the analysis worker.
  await page.goto(base + "/stock/NICA", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(5000);
  out.workerUrls = workers;
  out.workerUsed = workers.length > 0;
  out.signalPanelRendered = await page.evaluate(() =>
    Array.from(document.querySelectorAll("h2")).some((h) => h.textContent?.includes("Signals —"))
  );
  out.breakoutPanelRendered = await page.evaluate(() =>
    Array.from(document.querySelectorAll("h2")).some((h) => h.textContent?.includes("Breakout Signal"))
  );

  // Dashboard still fully renders after the changes (no missing panel).
  await page.goto(base + "/dashboard", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(5000);
  out.dashboardPanels = await page.evaluate(() => ({
    planets: document.querySelectorAll('[aria-label*="Open workspace"]').length,
    headings: Array.from(document.querySelectorAll("h3")).map((h) => h.textContent?.trim()).filter(Boolean).slice(0, 12),
    hasStreamBadge: !!document.querySelector('[title*="websocket"], [title*="stream"]'),
  }));

  await context.close();
} finally {
  await browser.close();
}
console.log(JSON.stringify(out, null, 2));
