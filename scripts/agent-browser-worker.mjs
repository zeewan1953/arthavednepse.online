/**
 * Playwright worker (step 3).
 *
 * Runs in its own Node process so a hung page can never block the app server.
 * Reads one JSON request on stdin, writes one JSON result on stdout.
 *
 * Limits:
 *  - headless Chromium, fresh context per run (no shared cookies or storage);
 *  - images, media and fonts are never downloaded;
 *  - every navigation and action has a hard timeout;
 *  - page HTML is capped at 3 MB;
 *  - the parent kills this process on timeout.
 *
 * It never solves or bypasses CAPTCHAs, logins or paywalls. A login or CAPTCHA
 * page is reported back as blocked.
 */

import { chromium } from "playwright";

const MAX_HTML = 3 * 1024 * 1024;

function fail(error, errorKind = "worker") {
  process.stdout.write(JSON.stringify({ ok: false, pages: [], error: String(error), errorKind, notes: [] }));
  process.exit(0);
}

function looksBlocked(html, finalUrl) {
  const head = html.slice(0, 20_000).toLowerCase();
  if (/g-recaptcha|hcaptcha|cf-turnstile|are you a robot|verify you are human/.test(head)) return "captcha";
  if (/\/login|\/signin|please log in|please sign in/.test(head + " " + finalUrl.toLowerCase())) return "login";
  return null;
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}

async function main() {
  const raw = await readStdin();
  let req;
  try {
    req = JSON.parse(raw);
  } catch {
    fail("request is not valid JSON", "worker");
  }

  const url = String(req?.url ?? "");
  if (!/^https?:\/\//i.test(url)) fail("url must start with http:// or https://", "unsupported");

  const timeoutMs = Math.min(Math.max(Number(req.timeoutMs) || 45_000, 1_000), 120_000);
  const waitMs = Math.min(Math.max(Number(req.waitMs) || 0, 0), 10_000);
  const maxPages = Math.min(Math.max(Number(req.pagination?.maxPages) || 1, 1), 10);
  const nextSelector = req.pagination?.nextSelector ? String(req.pagination.nextSelector) : null;
  const userAgent = String(req.userAgent || "Atharv/1.0 (Nepse data agent)");

  let browser;
  const pages = [];
  try {
    browser = await chromium.launch({
      headless: true,
      args: ["--disable-dev-shm-usage", "--disable-gpu", "--no-first-run", "--no-default-browser-check"],
    });
    const context = await browser.newContext({
      userAgent,
      viewport: { width: 1366, height: 900 },
      javaScriptEnabled: true,
      ignoreHTTPSErrors: false,
      locale: "en-US",
      timezoneId: "Asia/Kathmandu",
    });
    context.setDefaultTimeout(timeoutMs);
    context.setDefaultNavigationTimeout(timeoutMs);

    await context.route("**/*", (route) => {
      const type = route.request().resourceType();
      if (type === "image" || type === "media" || type === "font") return route.abort();
      const scheme = route.request().url().split(":")[0].toLowerCase();
      if (!["http", "https", "data", "blob"].includes(scheme)) return route.abort();
      return route.continue();
    });

    const page = await context.newPage();
    let current = url;

    for (let i = 0; i < maxPages; i++) {
      const response = await page.goto(current, { waitUntil: "domcontentloaded", timeout: timeoutMs });
      const status = response?.status() ?? 0;
      if (status === 401 || status === 403 || status === 429) {
        fail(`HTTP ${status} on ${current}: access is not permitted for automatic reads`, "blocked");
      }

      if (req.waitForSelector) {
        await page
          .waitForSelector(String(req.waitForSelector), { timeout: timeoutMs, state: "attached" })
          .catch(() => null);
      }
      if (waitMs) await page.waitForTimeout(waitMs);
      else await page.waitForTimeout(400); // let small scripts run

      const html = (await page.content()).slice(0, MAX_HTML);
      const blocked = looksBlocked(html, page.url());
      if (blocked) fail(`page shows a ${blocked} wall; automatic access is not allowed`, "blocked");

      pages.push({ url: page.url(), html });
      if (!nextSelector || pages.length >= maxPages) break;

      const next = page.locator(nextSelector).first();
      const count = await next.count().catch(() => 0);
      if (!count) break;
      const disabled = await next.isDisabled().catch(() => false);
      if (disabled) break;

      const href = await next.getAttribute("href").catch(() => null);
      const before = pages[pages.length - 1].html;
      if (href && !href.startsWith("#") && !/^javascript:/i.test(href)) {
        current = new URL(href, page.url()).toString();
      } else {
        await next.click({ timeout: timeoutMs }).catch(() => null);
        await page.waitForTimeout(waitMs || 800);
        const after = (await page.content()).slice(0, MAX_HTML);
        if (after === before) break; // no change means no more pages
        pages.push({ url: page.url(), html: after });
        break; // click-based paging is followed by one step only, on purpose
      }
    }

    if (!pages.length) fail("no page content was read", "unsupported");
    process.stdout.write(JSON.stringify({ ok: true, pages, notes: [`rendered ${pages.length} page(s)`] }));
  } catch (e) {
    const message = String(e?.message ?? e);
    const timedOut = /timeout/i.test(message);
    fail(message, timedOut ? "timeout" : "worker");
  } finally {
    if (browser) await browser.close().catch(() => null);
  }
}

main();
