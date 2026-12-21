#!/usr/bin/env node
/**
 * Fill long daily history (listing -> today) for NEPSE stocks from the
 * ShareHub-sourced CSV mirror into the chart Turso database.
 *
 * Why: /api/chart/udf/history serves ohlcv_daily (merged with the live
 * NEPSE ~1-year endpoint, NEPSE wins on overlap). Many old stocks only had
 * the ~1 year NEPSE window stored (e.g. 216 bars from 2025-12-11), while
 * ShareHub carries each stock from its listing (commonly 2012-2013).
 * The public mirror menaceXnadin/nepse-historical-market-data-csv is daily
 * rebuilt from ShareHub's candle API; its NABIL/SCB row counts were verified
 * to equal ShareHub totalItems exactly before this import was run.
 *
 * Safety:
 *  - Rows already in ohlcv_daily / stock_daily_ohlcv are never overwritten
 *    (only missing (symbol,date) rows are inserted, ON CONFLICT DO NOTHING).
 *  - Bad rows (bad date, close<=0, high<low) are skipped, never stored.
 *  - Rerunnable: CSVs are cached in the OS temp dir, existing dates are
 *    re-read per symbol, so a second run inserts nothing new.
 *  - symbols.first_trade is set (only where NULL) to the earliest stored
 *    trade date = listing proxy used by the chart.
 *
 * Usage:
 *   node scripts/import-sharehub-mirror-history.mjs --symbols=SCB,NICA
 *   node scripts/import-sharehub-mirror-history.mjs            (all stocks)
 *   node scripts/import-sharehub-mirror-history.mjs --dry-run  (no writes)
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createClient } from "@libsql/client";

const ROOT = process.cwd();
const REPO = "menaceXnadin/nepse-historical-market-data-csv";
const BRANCH = "master";
const CACHE = path.join(os.tmpdir(), "nepse-sharehub-mirror");
const UA = { "user-agent": "ActionNepseBot/1.0 (+local research)" };

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, "").split("=");
    return [k, v ?? true];
  }),
);
const ONLY = String(args.symbols ?? "").split(",").map((s) => s.trim().toUpperCase()).filter(Boolean);
const DRY = Boolean(args["dry-run"]);
const CONC = Math.max(1, Number(args.concurrency ?? 4));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function loadEnv() {
  const p = path.join(ROOT, ".env.local");
  const out = {};
  for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([\w.]+)\s*=\s*(.*)$/);
    if (m) out[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
  }
  return out;
}
const env = loadEnv();
const db = createClient({
  url: env.CHART_TURSO_DATABASE_URL || env.TURSO_DATABASE_URL,
  authToken: env.CHART_TURSO_AUTH_TOKEN || env.TURSO_AUTH_TOKEN,
});

async function fetchText(url, tries = 3) {
  for (let i = 1; i <= tries; i++) {
    try {
      const r = await fetch(url, { headers: UA });
      if (r.status === 429 || r.status >= 500) throw new Error(`HTTP ${r.status}`);
      if (!r.ok) return null;
      return await r.text();
    } catch (e) {
      if (i === tries) throw e;
      await sleep(700 * i);
    }
  }
}

async function csvList() {
  const tree = JSON.parse(await fetchText(
    `https://api.github.com/repos/${REPO}/git/trees/${BRANCH}?recursive=1`));
  return tree.tree
    .filter((t) => t.path.startsWith("data/stock/unadjusted/") && t.path.endsWith("_unadjusted.csv"))
    .map((t) => t.path)
    .sort();
}

async function downloadAll(pathsCsv) {
  fs.mkdirSync(CACHE, { recursive: true });
  const todo = pathsCsv.filter((p) => {
    const f = path.join(CACHE, path.basename(p));
    return !fs.existsSync(f) || fs.statSync(f).size < 100;
  });
  let done = 0;
  const queue = [...todo];
  async function worker() {
    while (queue.length) {
      const p = queue.shift();
      const f = path.join(CACHE, path.basename(p));
      const txt = await fetchText(`https://raw.githubusercontent.com/${REPO}/${BRANCH}/${p}`);
      if (!txt || !txt.startsWith("time,")) throw new Error(`bad csv for ${p}`);
      fs.writeFileSync(f, txt);
      done++;
      if (done % 50 === 0) console.log(`  downloaded ${done}/${todo.length}`);
    }
  }
  await Promise.all(Array.from({ length: CONC }, worker));
  console.log(`  cache: ${pathsCsv.length} files (${todo.length} downloaded)`);
}

function parseCsv(file) {
  const lines = fs.readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean);
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const f = lines[i].split(",");
    if (f.length < 7) continue;
    const [date, symbol, open, close, high, low, volume] = f;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const o = Number(open), c = Number(close), h = Number(high), l = Number(low);
    const v = volume === "" ? null : Number(volume);
    if (!(c > 0) || !(o > 0) || !(h >= l)) continue;
    rows.push({ date, symbol: symbol.trim().toUpperCase(), open: o, close: c, high: h, low: l, volume: Number.isFinite(v) ? Math.round(v) : null });
  }
  return rows;
}

async function dbRetry(fn, label) {
  let lastErr;
  for (let i = 1; i <= 6; i++) {
    try { return await fn(); } catch (e) {
      lastErr = e;
      console.log(`  retry ${i}/6 after error (${label}): ${e.message}`);
      await sleep(1500 * i);
    }
  }
  throw lastErr;
}

async function existingDates(table, sym, dateCol) {
  const r = await dbRetry(() => db.execute({ sql: `SELECT ${dateCol} d FROM ${table} WHERE symbol = ?`, args: [sym] }), `dates ${sym}`);
  return new Set(r.rows.map((x) => String(x.d)));
}

async function insertMissing(sym, rows, table) {
  const now = new Date().toISOString();
  let inserted = 0;
  for (let i = 0; i < rows.length; i += 400) {
    const chunk = rows.slice(i, i + 400);
    const stmts = table === "daily"
      ? chunk.map((r) => ({
          sql: `INSERT INTO ohlcv_daily (symbol, trade_date, open, high, low, close, prev_close, volume, turnover, trades, source, fetched_at, status)
                VALUES (?, ?, ?, ?, ?, ?, NULL, ?, 0, 0, 'sharehub-price-history', ?, 'ok')
                ON CONFLICT(symbol, trade_date) DO NOTHING`,
          args: [sym, r.date, r.open, r.high, r.low, r.close, r.volume, now],
        }))
      : chunk.map((r) => ({
          sql: `INSERT INTO stock_daily_ohlcv (tradeDate, symbol, open, high, low, close, volume, value)
                VALUES (?, ?, ?, ?, ?, ?, ?, 0) ON CONFLICT(tradeDate, symbol) DO NOTHING`,
          args: [r.date, sym, r.open, r.high, r.low, r.close, r.volume ?? 0],
        }));
    const res = await dbRetry(() => db.batch(stmts, "write"), `batch ${sym} ${table}`);
    inserted += res.reduce((a, x) => a + Number(x.rowsAffected ?? 0), 0);
  }
  return table === "daily" ? { inserted } : { inserted2: inserted };
}

async function main() {
  let pathsCsv = await csvList();
  if (ONLY.length) pathsCsv = pathsCsv.filter((p) => ONLY.includes(path.basename(p).replace(/_unadjusted\.csv$/, "").toUpperCase()));
  console.log(`symbols to process: ${pathsCsv.length}${ONLY.length ? " (" + ONLY.join(",") + ")" : ""} dry=${DRY}`);
  if (!DRY) await downloadAll(pathsCsv);

  let symCount = 0, totalInserted = 0, totalInserted2 = 0, skippedNoCsv = 0;
  for (const p of pathsCsv) {
    const file = path.join(CACHE, path.basename(p));
    if (!fs.existsSync(file)) { console.log(`SKIP (no cache, dry-run?) ${p}`); skippedNoCsv++; continue; }
    const rows = parseCsv(file);
    if (!rows.length) { console.log(`SKIP (empty/bad csv) ${p}`); skippedNoCsv++; continue; }
    const sym = rows[0].symbol;
    const [haveDaily, haveStock] = await Promise.all([
      existingDates("ohlcv_daily", sym, "trade_date"),
      existingDates("stock_daily_ohlcv", sym, "tradeDate"),
    ]);
    const missing = rows.filter((r) => !haveDaily.has(r.date));
    const missing2 = rows.filter((r) => !haveStock.has(r.date));
    const span = `${rows[0].date}..${rows[rows.length - 1].date}`;
    if (DRY) {
      console.log(`${sym}: csv=${rows.length} [${span}] wouldAdd=${missing.length} wouldAddStock=${missing2.length} existingDaily=${haveDaily.size}`);
      continue;
    }
    let ins = { inserted: 0, inserted2: 0 };
    // Insert per-table missing sets (each guarded by its own existing set).
    if (missing.length) ins.inserted = (await insertMissing(sym, missing, "daily")).inserted;
    if (missing2.length) ins.inserted2 = (await insertMissing(sym, missing2, "stock")).inserted2;
    totalInserted += ins.inserted; totalInserted2 += ins.inserted2;
    const first = rows[0].date;
    await dbRetry(() => db.execute({
      sql: "UPDATE symbols SET first_trade = ? WHERE symbol = ? AND (first_trade IS NULL OR first_trade = '')",
      args: [first, sym],
    }), `first_trade ${sym}`);
    symCount++;
    if (symCount % 25 === 0 || ONLY.length) {
      console.log(`[${symCount}/${pathsCsv.length}] ${sym}: csv=${rows.length} [${span}] +daily=${ins.inserted} +stock=${ins.inserted2}`);
    }
  }
  console.log(JSON.stringify({ symbolsProcessed: symCount, insertedOhlcvDaily: totalInserted, insertedStockDaily: totalInserted2, skippedNoCsv }));
}

main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
