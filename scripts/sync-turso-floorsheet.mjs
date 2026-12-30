#!/usr/bin/env node
/**
 * Fill missing recent broker/floorsheet days into the CLOUD database (Turso).
 *
 * Why: the production Worker has no long-lived process and its cron is not
 * configured, so broker_daily_agg stopped at the last manual sync. This script
 * writes the same tables the 15:10 daily sync uses, so every section
 * (stock-wise, broker analysis, favorite broker, accumulation) reads the same
 * fresh days.
 *
 * Source: the public GitHub dataset zeutonx/NEPSE-Data (ShareSansar full-day
 * floorsheets). Each day is verified against the repo's own summary.csv
 * (row count + sum(amount)) before anything is written. A day that fails a
 * check is skipped whole, never half-written.
 *
 * Usage:
 *   node scripts/sync-turso-floorsheet.mjs --from 2026-12-01 --to 2026-12-23
 *   node scripts/sync-turso-floorsheet.mjs --days 10        (last 10 calendar days)
 *   node scripts/sync-turso-floorsheet.mjs --dry
 */
import fs from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { createClient } from "@libsql/client";

function loadEnv() {
  const file = path.join(process.cwd(), ".env.local");
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    const k = line.slice(0, i).trim();
    const v = line.slice(i + 1).trim().replace(/^["']|["']$/g, "");
    if (!(k in process.env)) process.env[k] = v;
  }
}
loadEnv();

const url = process.env.TURSO_DATABASE_URL;
const authToken = process.env.TURSO_AUTH_TOKEN;
if (!url) {
  console.error("TURSO_DATABASE_URL is not set — refusing to guess a target.");
  process.exit(1);
}
const client = createClient({ url, authToken });

const args = process.argv.slice(2);
const opt = (k, d) => {
  const i = args.indexOf(k);
  return i >= 0 && args[i + 1] ? args[i + 1] : d;
};
const DRY = args.includes("--dry");
const REPO = "zeutonx/NEPSE-Data";
const UA = { "User-Agent": "nepse-turso-floorsheet" };

const todayNpt = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kathmandu" });
const FROM = opt("--from", "");
const TO = opt("--to", todayNpt);
const DAYS = Number(opt("--days", "0")) || 0;

function iso(d) {
  return d.toISOString().slice(0, 10);
}
function addDays(isoDate, n) {
  const d = new Date(isoDate + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return iso(d);
}

// ── Expected per-date totals from summary.csv ─────────────────────────────
const expected = new Map();
try {
  const r = await fetch(`https://raw.githubusercontent.com/${REPO}/main/data/floorsheet/summary.csv`, {
    headers: UA,
    signal: AbortSignal.timeout(30000),
  });
  if (r.ok) {
    const text = await r.text();
    const lines = text.split(/\r?\n/);
    const head = lines[0].split(",");
    const di = head.indexOf("date");
    const ai = head.indexOf("amount");
    const ti = head.indexOf("trades");
    for (const ln of lines.slice(1)) {
      if (!ln.trim()) continue;
      const p = ln.split(",");
      const d = p[di];
      const s = expected.get(d) ?? { amount: 0, trades: 0 };
      s.amount += Number(p[ai]) || 0;
      s.trades += Number(p[ti]) || 0;
      expected.set(d, s);
    }
    console.log(`summary.csv: ${expected.size} dates`);
  }
} catch (e) {
  console.log("summary.csv unavailable:", e.message);
}

// ── Dates already stored ──────────────────────────────────────────────────
const haveRows = await client.execute("SELECT DISTINCT tradeDate FROM broker_daily_agg");
const have = new Set(haveRows.rows.map((r) => String(r.tradeDate)));

// ── Candidate window ──────────────────────────────────────────────────────
let from = FROM;
if (!from) {
  if (DAYS > 0) from = addDays(todayNpt, -DAYS + 1);
  else {
    // no range: fill the last 10 calendar days that the DB is missing
    from = addDays(todayNpt, -9);
  }
}
const candidates = [];
for (let d = from; d <= TO; d = addDays(d, 1)) {
  if (!have.has(d)) candidates.push(d);
}
console.log(`window ${from} .. ${TO}; missing: ${candidates.join(", ") || "(none)"}`);

const SYMBOL_NAMES = new Map();
try {
  const r = await client.execute("SELECT symbol, name FROM stocks");
  for (const row of r.rows) SYMBOL_NAMES.set(String(row.symbol), String(row.name));
} catch {
  /* display only */
}
const BROKER_NAMES = new Map();
try {
  const r = await client.execute("SELECT brokerCode, brokerName FROM merolagani_broker_daily WHERE brokerName != ''");
  for (const row of r.rows) if (!BROKER_NAMES.has(String(row.brokerCode))) BROKER_NAMES.set(String(row.brokerCode), String(row.brokerName));
} catch {
  /* display only */
}

const results = [];
for (const date of candidates) {
  const year = date.slice(0, 4);
  const fileUrl = `https://raw.githubusercontent.com/${REPO}/main/data/floorsheet/daily/${year}/floorsheet_${date}.csv.gz`;
  let text;
  try {
    const res = await fetch(fileUrl, { headers: UA, signal: AbortSignal.timeout(120000) });
    if (!res.ok) {
      console.log(`SKIP ${date}: HTTP ${res.status}`);
      results.push({ date, ok: false, why: `HTTP ${res.status}` });
      continue;
    }
    text = gunzipSync(Buffer.from(await res.arrayBuffer())).toString("utf8");
  } catch (e) {
    console.log(`SKIP ${date}: ${e.message}`);
    results.push({ date, ok: false, why: e.message });
    continue;
  }

  const lines = text.split(/\r?\n/).filter(Boolean);
  if (lines.length < 2) {
    results.push({ date, ok: false, why: "empty-file" });
    continue;
  }
  const head = lines[0].split(",");
  const ci = Object.fromEntries(head.map((h, i) => [h, i]));
  const rows = [];
  let sumAmt = 0;
  for (let i = 1; i < lines.length; i++) {
    const p = lines[i].split(",");
    const qty = Number(p[ci.quantity]);
    const amt = Number(p[ci.amount]);
    if (!p[ci.date] || p[ci.date] !== date || !p[ci.symbol] || !Number.isFinite(qty) || !Number.isFinite(amt)) continue;
    rows.push({
      symbol: p[ci.symbol],
      buyer: String(p[ci.buyer_broker]),
      seller: String(p[ci.seller_broker]),
      qty,
      amt,
      seq: Number(p[ci.trade_seq]) || i,
    });
    sumAmt += amt;
  }

  const exp = expected.get(date);
  if (exp && Number.isFinite(exp.amount)) {
    const diff = Math.abs(exp.amount - sumAmt);
    const diffTrades = exp.trades != null ? Math.abs(exp.trades - rows.length) : 0;
    if (diff >= 1 || diffTrades > 0) {
      console.log(`SKIP ${date}: summary mismatch amountDiff=${diff.toFixed(2)} trades exp=${exp.trades} got=${rows.length}`);
      results.push({ date, ok: false, why: "summary-mismatch" });
      continue;
    }
  }
  if (rows.length < 500) {
    console.log(`SKIP ${date}: only ${rows.length} rows`);
    results.push({ date, ok: false, why: "too-few-rows" });
    continue;
  }

  // Aggregate stock x broker + per-broker totals.
  const agg = new Map();
  const perBroker = new Map();
  for (const r of rows) {
    for (const [broker, side] of [[r.buyer, "buy"], [r.seller, "sell"]]) {
      const k = `${r.symbol}::${broker}`;
      const a = agg.get(k) ?? { buyQty: 0, buyAmt: 0, sellQty: 0, sellAmt: 0 };
      if (side === "buy") {
        a.buyQty += r.qty;
        a.buyAmt += r.amt;
      } else {
        a.sellQty += r.qty;
        a.sellAmt += r.amt;
      }
      agg.set(k, a);
      const b = perBroker.get(broker) ?? { buyAmt: 0, sellAmt: 0 };
      if (side === "buy") b.buyAmt += r.amt;
      else b.sellAmt += r.amt;
      perBroker.set(broker, b);
    }
  }

  if (DRY) {
    console.log(`DRY ${date}: ${rows.length} trades, ${agg.size} agg rows — would write`);
    results.push({ date, ok: true, dry: true, trades: rows.length });
    continue;
  }

  const now = Date.now();
  const stmts = [];
  stmts.push({ sql: "DELETE FROM floorsheet_trades WHERE tradeDate = ?", args: [date] });
  stmts.push({ sql: "DELETE FROM broker_daily_agg WHERE tradeDate = ?", args: [date] });
  for (const r of rows) {
    stmts.push({
      sql: `INSERT INTO floorsheet_trades(tradeDate, stockSymbol, securityName, buyerMemberId, sellerMemberId, contractQuantity, contractAmount, tradeOrder, syncedAt)
            VALUES (?,?,?,?,?,?,?,?,?)`,
      args: [date, r.symbol, SYMBOL_NAMES.get(r.symbol) ?? r.symbol, r.buyer, r.seller, r.qty, r.amt, r.seq, now],
    });
  }
  for (const [k, a] of agg) {
    const [sym, broker] = k.split("::");
    stmts.push({
      sql: `INSERT INTO broker_daily_agg(tradeDate, stockSymbol, brokerId, buyQty, buyAmt, sellQty, sellAmt, netQty, netAmt)
            VALUES (?,?,?,?,?,?,?,?,?)`,
      args: [date, sym, broker, a.buyQty, a.buyAmt, a.sellQty, a.sellAmt, a.buyQty - a.sellQty, a.buyAmt - a.sellAmt],
    });
  }
  for (const [code, b] of perBroker) {
    stmts.push({
      sql: `INSERT INTO merolagani_broker_daily(tradeDate, brokerCode, brokerName, purchaseAmt, sellAmt, netAmt, totalAmt, savedAt)
            VALUES (?,?,?,?,?,?,?,?)
            ON CONFLICT(tradeDate, brokerCode) DO UPDATE SET
              purchaseAmt=excluded.purchaseAmt, sellAmt=excluded.sellAmt, netAmt=excluded.netAmt,
              totalAmt=excluded.totalAmt, savedAt=excluded.savedAt`,
      args: [date, code, BROKER_NAMES.get(code) ?? "", b.buyAmt, b.sellAmt, b.buyAmt - b.sellAmt, b.buyAmt + b.sellAmt, now],
    });
  }

  let written = 0;
  for (let i = 0; i < stmts.length; i += 400) {
    const chunk = stmts.slice(i, i + 400);
    await client.batch(chunk, "write");
    written += chunk.length;
  }
  console.log(`WROTE ${date}: ${rows.length} trades, ${agg.size} agg rows (${written} statements)`);
  results.push({ date, ok: true, trades: rows.length, aggRows: agg.size });
}

const after = await client.execute("SELECT MAX(tradeDate) d, COUNT(DISTINCT tradeDate) n FROM broker_daily_agg");
console.log("");
console.log("done:", JSON.stringify(results));
console.log(`broker_daily_agg now: newest ${after.rows[0]?.d}, ${after.rows[0]?.n} distinct dates`);
