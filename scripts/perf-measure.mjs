/**
 * First-visit / repeat-visit performance measurement (Playwright + CDP).
 *
 *   node scripts/perf-measure.mjs http://127.0.0.1:58082 /dashboard before
 *
 * Prints JSON metrics: TTFB, FCP, LCP, INP (worst interaction), CLS, JS/CSS/
 * total transfer bytes, request count, main-thread long tasks, JS heap.
 * "cold" = a brand new browser context (empty browser cache, no service
 * worker); "repeat" = a second load in the same context (warm browser cache).
 */
import { chromium } from "playwright";
import fs from "node:fs";

const base = process.argv[2] || "http://127.0.0.1:58082";
// Git Bash rewrites a leading "/" argument into a Windows path, so accept
// "dashboard" (or an absolute path) and normalise it here.
const rawRoute = process.argv[3] || "dashboard";
const route = "/" + (rawRoute.split("/").filter(Boolean).pop() || "dashboard");
const label = process.argv[4] || "run";
const OUT = process.argv[5] || `.tmp-perf-${label}.json`;
const USER = "041008";
const PASS = "1953";

async function newSession(browser, opts = {}) {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, ...opts });
  const page = await context.newPage();
  const counters = { requests: 0, transferBytes: 0, jsBytes: 0, cssBytes: 0, fontBytes: 0, imgBytes: 0, apiBytes: 0, fromCache: 0, statuses: {} };
  page.on("response", async (res) => {
    counters.requests += 1;
    counters.statuses[res.status()] = (counters.statuses[res.status()] || 0) + 1;
    if (res.fromServiceWorker()) counters.fromCache += 1;
    const req = res.request();
    if (req.resourceType() === "document" && req.url() === base + route) {
      // Sizes come from the CDP network records below (encodedBodySize).
    }
    return;
  });
  return { context, page, counters };
}

async function measureFirstLoad(page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Performance.enable");
  const sizes = { total: 0, js: 0, css: 0, font: 0, img: 0, api: 0, doc: 0, requests: 0, apiRequests: 0, cached: 0 };
  cdp.on("Network.loadingFinished", async (e) => {
    try {
      const { encodedDataLength } = e;
      sizes.total += encodedDataLength || 0;
      sizes.requests += 1;
    } catch { /* ignore */ }
  });
  cdp.on("Network.responseReceived", (e) => {
    const type = e.type;
    const size = e.response?.encodedDataLength || 0;
    if (type === "Script") sizes.js += size;
    else if (type === "Stylesheet") sizes.css += size;
    else if (type === "Font") sizes.font += size;
    else if (type === "Image") sizes.img += size;
    else if (type === "XHR" || type === "Fetch") sizes.api += size;
    else if (type === "Document") sizes.doc += size;
    if (e.response?.fromDiskCache || e.response?.fromServiceWorker) sizes.cached += 1;
    if (type === "XHR" || type === "Fetch") sizes.apiRequests += 1;
  });

  // Observers must be installed before the document starts loading.
  await page.addInitScript(() => {
    window.__perf = { lcp: 0, cls: 0, inp: 0, longTasks: 0, longTaskMs: 0, lcpEl: "" };
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          window.__perf.lcp = entry.startTime;
          window.__perf.lcpEl = entry.element ? (entry.element.tagName + "." + (entry.element.className || "")) .slice(0, 120) : "";
        }
      }).observe({ type: "largest-contentful-paint", buffered: true });
    } catch {}
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (!entry.hadRecentInput) window.__perf.cls += entry.value;
        }
      }).observe({ type: "layout-shift", buffered: true });
    } catch {}
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (entry.interactionId) window.__perf.inp = Math.max(window.__perf.inp, entry.duration);
        }
      }).observe({ type: "event", buffered: true, durationThreshold: 16 });
    } catch {}
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) { window.__perf.longTasks += 1; window.__perf.longTaskMs += entry.duration; }
      }).observe({ type: "longtask", buffered: true });
    } catch {}
    return true;
  });

  const t0 = Date.now();
  await cdp.send("Network.clearBrowserCache");
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
  await page.goto(base + route, { waitUntil: "load", timeout: 120_000 });
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: false });
  const loadMs = Date.now() - t0;
  await page.waitForTimeout(6000);
  // one real interaction so INP has a sample
  await page.mouse.click(5, 5).catch(() => {});
  await page.waitForTimeout(1200);

  const nav = await page.evaluate(() => {
    const n = performance.getEntriesByType("navigation")[0];
    const paints = performance.getEntriesByType("paint");
    const fcp = paints.find((p) => p.name === "first-contentful-paint")?.startTime ?? 0;
    return {
      ttfb: n ? n.responseStart - n.startTime : 0,
      domContentLoaded: n ? n.domContentLoadedEventEnd : 0,
      loadEvent: n ? n.loadEventEnd : 0,
      fcp,
      transferSize: n ? n.transferSize : 0,
      decodedHtml: n ? n.decodedBodySize : 0,
    };
  });
  const resourceBytes = await page.evaluate(() => {
    const list = performance.getEntriesByType("resource");
    const sum = (fn) => list.filter(fn).reduce((a, r) => a + (r.transferSize || 0), 0);
    return {
      fromResourceTiming: {
        total: sum(() => true),
        js: sum((r) => /\\.js(\\?|$)/.test(r.name) && r.name.includes("/_next/")),
        css: sum((r) => r.initiatorType === "link" || r.name.endsWith(".css")),
        font: sum((r) => /\.(woff2?|ttf)(\?|$)/.test(r.name)),
        img: sum((r) => r.initiatorType === "img" || /\.(webp|png|jpe?g|svg|ico)(\?|$)/.test(r.name)),
        api: sum((r) => r.name.includes("/api/")),
        requests: list.length,
        cached: list.filter((r) => r.transferSize === 0).length,
      },
    };
  });
  const perf = await page.evaluate(() => ({
    ...window.__perf,
    heapMB: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null,
    domNodes: document.querySelectorAll("*").length,
    jsBundleBytes: performance.getEntriesByType("resource")
      .filter((r) => r.name.includes("/_next/static/") && r.name.endsWith(".js"))
      .reduce((a, r) => a + (r.encodedBodySize || r.transferSize || 0), 0),
    resourceCount: performance.getEntriesByType("resource").length,
  }));
  const titles = await page.title();
  return { label, route, cold: { ...nav, ...perf, ...resourceBytes, network: sizes, loadMs, title: titles } };
}

async function measureRepeat(page) {
  const sizes = { total: 0, js: 0, css: 0, font: 0, img: 0, api: 0, requests: 0, apiRequests: 0, cached: 0 };
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Network.enable");
  cdp.on("Network.loadingFinished", (e) => { sizes.total += e.encodedDataLength || 0; sizes.requests += 1; });
  cdp.on("Network.responseReceived", (e) => {
    const size = e.response?.encodedDataLength || 0;
    if (e.type === "Script") sizes.js += size;
    else if (e.type === "Stylesheet") sizes.css += size;
    else if (e.type === "Font") sizes.font += size;
    else if (e.type === "Image") sizes.img += size;
    else if (e.type === "XHR" || e.type === "Fetch") sizes.api += size;
    if (e.response?.fromDiskCache || e.response?.fromServiceWorker) sizes.cached += 1;
    if (e.type === "XHR" || e.type === "Fetch") sizes.apiRequests += 1;
  });
  const t0 = Date.now();
  await page.goto(base + route, { waitUntil: "load", timeout: 120_000 });
  const loadMs = Date.now() - t0;
  await page.waitForTimeout(6000);
  const nav = await page.evaluate(() => {
    const n = performance.getEntriesByType("navigation")[0];
    const paints = performance.getEntriesByType("paint");
    return {
      ttfb: n ? n.responseStart - n.startTime : 0,
      fcp: paints.find((p) => p.name === "first-contentful-paint")?.startTime ?? 0,
      loadEvent: n ? n.loadEventEnd : 0,
      transferSize: n ? n.transferSize : 0,
    };
  });
  const jsBytes = await page.evaluate(() => performance.getEntriesByType("resource")
    .filter((r) => r.name.includes("/_next/static/") && r.name.endsWith(".js"))
    .reduce((a, r) => a + (r.encodedBodySize || r.transferSize || 0), 0));
  return { label, route, repeat: { ...nav, network: sizes, loadMs, jsBundleBytes: jsBytes } };
}

const browser = await chromium.launch();
const result = {};
try {
  const { context, page } = await newSession(browser);
  // Log in once so the measured visit is a real authenticated dashboard.
  await page.goto(base + "/login", { waitUntil: "domcontentloaded", timeout: 60_000 }).catch(() => {});
  try {
    await page.fill('input[placeholder="you@example.com"]', USER, { timeout: 8000 });
    await page.fill('input[type="password"]', PASS, { timeout: 8000 });
    await page.keyboard.press("Enter");
    await page.waitForURL((u) => !u.pathname.includes("/login"), { timeout: 30_000 });
  } catch { result.login = "skipped/failed"; }
  result.first = await measureFirstLoad(page);
  result.repeat = await measureRepeat(page);
  await context.close();
} finally {
  await browser.close();
}
fs.writeFileSync(OUT, JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
