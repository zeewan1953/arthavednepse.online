/**
 * Local TMS automation helper.
 *
 * Single:
 *   node scripts/tms-automate.mjs --broker=58 --side=BUY --symbol=NABIL --qty=10 --price=1200
 *
 * Bulk (base64-encoded JSON array of {side,symbol,qty,price}):
 *   node scripts/tms-automate.mjs --broker=58 --data=<base64>
 *
 * It opens a Chromium window with a PERSISTENT profile so your TMS login
 * session is reused. It fills the form. It does NOT submit unless --submit is
 * passed; otherwise it fills one order and waits for you to press Enter before
 * moving to the next.
 *
 * Requires: npx playwright install chromium (once).
 */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import readline from "node:readline";

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, "").split("=");
    return [k, v ?? "true"];
  }),
);

const broker = String(args.broker ?? "01").padStart(2, "0");
const submit = args.submit === "true";

let orders = [];
if (args.data) {
  try {
    const json = Buffer.from(args.data, "base64").toString("utf8");
    orders = JSON.parse(json);
  } catch (e) {
    console.error("Bad --data:", e?.message);
    process.exit(1);
  }
} else {
  const side = String(args.side ?? "BUY").toUpperCase();
  const symbol = String(args.symbol ?? "").toUpperCase();
  const qty = String(args.qty ?? "");
  const price = String(args.price ?? "");
  if (!symbol || !qty || !price) {
    console.error("Missing --symbol, --qty or --price (or --data)");
    process.exit(1);
  }
  orders = [{ side, symbol, qty, price }];
}

if (!Array.isArray(orders) || orders.length === 0) {
  console.error("No orders to process");
  process.exit(1);
}

const url = `https://tms${broker}.nepsetms.com.np/tms/me/memberclientorderentry`;
const profileDir = resolve(process.cwd(), ".tms-profile");
mkdirSync(profileDir, { recursive: true });

const browser = await chromium.launchPersistentContext(profileDir, {
  headless: false,
  viewport: { width: 1280, height: 800 },
});
const page = browser.pages()[0] ?? (await browser.newPage());

const tryFill = async (selectors, value) => {
  for (const sel of selectors) {
    const el = page.locator(sel).first();
    if (await el.count().catch(() => 0)) {
      await el.fill(String(value)).catch(() => {});
      return sel;
    }
  }
  return null;
};

const waitForEnter = (msg) =>
  new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question(msg, () => {
      rl.close();
      resolve();
    });
  });

for (let i = 0; i < orders.length; i++) {
  const o = orders[i];
  const side = String(o.side ?? "BUY").toUpperCase();
  const symbol = String(o.symbol ?? "").toUpperCase();
  const qty = String(o.qty ?? "");
  const price = String(o.price ?? "");
  console.log(`\n=== Order ${i + 1}/${orders.length}: ${side} ${symbol} qty=${qty} price=${price} ===`);

  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForLoadState("networkidle", { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(2000);

  const sideSel = await tryFill(
    ["select[name*='side' i]", "select[name*='buysell' i]", "select[name*='orderType' i]", "select[id*='side' i]"],
    side,
  );
  console.log("side:", sideSel ?? "NOT FOUND");

  const symSel = await tryFill(
    ["input[name*='symbol' i]", "input[name*='scrip' i]", "input[name*='stock' i]", "input[placeholder*='symbol' i]", "input[id*='symbol' i]"],
    symbol,
  );
  console.log("symbol:", symSel ?? "NOT FOUND");

  const qtySel = await tryFill(
    ["input[name*='quantity' i]", "input[name*='qty' i]", "input[name*='units' i]", "input[placeholder*='qty' i]", "input[id*='qty' i]"],
    qty,
  );
  console.log("qty:", qtySel ?? "NOT FOUND");

  const priceSel = await tryFill(
    ["input[name*='price' i]", "input[name*='rate' i]", "input[name*='limitPrice' i]", "input[placeholder*='price' i]", "input[id*='price' i]"],
    price,
  );
  console.log("price:", priceSel ?? "NOT FOUND");

  await page.screenshot({ path: resolve(process.cwd(), `tms-automate-${i + 1}.png`) }).catch(() => {});
  console.log(`screenshot saved: tms-automate-${i + 1}.png`);

  if (submit) {
    const btn = page.locator("button:has-text('Submit'), button:has-text('Place Order'), input[type='submit']").first();
    if (await btn.count().catch(() => 0)) {
      await btn.click();
      console.log("Submitted.");
    } else {
      console.log("Submit button not found — submit manually.");
    }
    await page.waitForTimeout(3000);
  } else {
    await waitForEnter("Form filled. Review/submit in TMS, then press Enter here to continue to next order... ");
  }
}

console.log("\nAll orders processed.");
console.log("Browser stays open. Close it when done.");
await new Promise(() => {});
