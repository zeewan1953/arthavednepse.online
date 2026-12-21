#!/usr/bin/env node
/**
 * Direct ShareHub deep-history import for the symbols the CSV mirror is
 * missing. Page 1 gives totalItems/totalPages (pageSize fixed 10 server-side).
 * Every page is fetched; rows are inserted only where (symbol,date) is absent.
 * This is the same source as the mirror import, fetched directly, so it can
 * fill stocks the mirror repo never published (e.g. CYCLP, BANDIPUR-style
 * recent listings and anything ShareHub lists that the mirror missed).
 *
 * Usage: node scripts/_sharehub_direct_import.mjs [SYM1,SYM2,...]
 *        (no argument = all listed stocks that are under 5y or have <250 rows)
 */
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@libsql/client";
const ROOT = process.cwd();
const UA = "ActionNepseBot/1.0 (+local research)";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function loadEnv(p) {
  const out = {};
  for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([\w.]+)\s*=\s*(.*)$/);
    if (m) out[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
  }
  return out;
}
const env = loadEnv(path.join(ROOT, ".env.local"));
const db = createClient({ url: env.CHART_TURSO_DATABASE_URL || env.TURSO_DATABASE_URL, authToken: env.CHART_TURSO_AUTH_TOKEN || env.TURSO_AUTH_TOKEN });

async function dbRetry(fn, label) {
  let last;
  for (let i = 1; i <= 6; i++) {
    try { return await fn(); } catch (e) { last = e; console.log(`  retry ${i} (${label}): ${e.message}`); await sleep(1500 * i); }
  }
  throw last;
}
async function fetchJson(url, tries = 4) {
  for (let i = 1; i <= tries; i++) {
    try {
      const r = await fetch(url, { headers: { "user-agent": UA, accept: "application/json" } });
      if (r.status === 429 || r.status >= 500) throw new Error(`HTTP ${r.status}`);
      if (!r.ok) return null;
      return await r.json();
    } catch (e) { if (i === tries) throw e; await sleep(800 * i); }
  }
}
async function span(sym) {
  const r = await dbRetry(() => db.execute({ sql: "SELECT COUNT(*) n, MIN(trade_date) mn, MAX(trade_date) mx FROM ohlcv_daily WHERE symbol=?", args: [sym] }), `span ${sym}`);
  const x = r.rows[0];
  const years = x.mn ? (new Date(x.mx) - new Date(x.mn)) / 31557600000 : 0;
  return { n: Number(x.n), mn: x.mn, mx: x.mx, years };
}
async function existingDates(sym, table, col) {
  const r = await dbRetry(() => db.execute({ sql: `SELECT ${col} d FROM ${table} WHERE symbol=?`, args: [sym] }), `dates ${sym}`);
  return new Set(r.rows.map((x) => String(x.d)));
}
async function insertRows(sym, rows, table) {
  const now = new Date().toISOString();
  let inserted = 0;
  for (let i = 0; i < rows.length; i += 400) {
    const chunk = rows.slice(i, i + 400);
    const stmts = table === "daily"
      ? chunk.map((r) => ({
          sql: `INSERT INTO ohlcv_daily (symbol, trade_date, open, high, low, close, prev_close, volume, turnover, trades, source, fetched_at, status)
                VALUES (?, ?, ?, ?, ?, ?, NULL, ?, 0, 0, 'sharehub-price-history', ?, 'ok') ON CONFLICT(symbol, trade_date) DO NOTHING`,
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
  return inserted;
}

async function importSymbol(sym) {
  const p1 = await fetchJson(`https://sharehubnepal.com/data/api/v1/price-history?symbol=${encodeURIComponent(sym)}&pageSize=10&page=1`);
  if (!p1?.success) return { sym, note: "sharehub-error" };
  const d = p1.data;
  if (!d.totalItems) return { sym, note: "sharehub-0" };
  const all = [];
  const pages = d.totalPages;
  all.push(...(d.content ?? []));
  for (let page = 2; page <= pages; page++) {
    const b = await fetchJson(`https://sharehubnepal.com/data/api/v1/price-history?symbol=${encodeURIComponent(sym)}&pageSize=10&page=${page}`);
    if (!b?.success) return { sym, note: `page${page}-fail` };
    all.push(...(b.data.content ?? []));
    if (page % 50 === 0) await sleep(120);
  }
  const rows = [];
  for (const r of all) {
    const date = String(r.date ?? "").slice(0, 10);
    const o = Number(r.open), h = Number(r.high), l = Number(r.low), c = Number(r.close);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !(c > 0) || !(o > 0) || !(h >= l)) continue;
    rows.push({ date, open: o, high: h, low: l, close: c, volume: Number.isFinite(Number(r.volume)) ? Math.round(Number(r.volume)) : null });
  }
  if (!rows.length) return { sym, note: "no-valid-rows" };
  rows.sort((a, b) => a.date.localeCompare(b.date));
  const [haveD, haveS] = await Promise.all([existingDates(sym, "ohlcv_daily", "trade_date"), existingDates(sym, "stock_daily_ohlcv", "tradeDate")]);
  const missD = rows.filter((r) => !haveD.has(r.date));
  const missS = rows.filter((r) => !haveS.has(r.date));
  let insD = 0, insS = 0;
  if (missD.length) insD = await insertRows(sym, missD, "daily");
  if (missS.length) insS = await insertRows(sym, missS, "stock");
  await dbRetry(() => db.execute({ sql: "UPDATE symbols SET first_trade=? WHERE symbol=? AND (first_trade IS NULL OR first_trade='')", args: [rows[0].date, sym] }), `ft ${sym}`);
  const after = await span(sym);
  return { sym, server: d.totalItems, fetched: rows.length, span: `${rows[0].date}..${rows[rows.length - 1].date}`, insD, insS, after: `${after.n}[${after.mn}..${after.mx}]` };
}

async function main() {
  const arg = (process.argv[2] ?? "").split(",").map((s) => s.trim().toUpperCase()).filter(Boolean);
  let list = arg;
  if (!list.length) {
    const r = await dbRetry(() => db.execute(`SELECT s.symbol FROM symbols s WHERE s.kind='stock' AND s.listed=1
      AND NOT EXISTS (SELECT 1 FROM ohlcv_daily d WHERE d.symbol=s.symbol AND d.trade_date < date('now','-5 years'))
      ORDER BY s.symbol`), "candidates");
    list = r.rows.map((x) => String(x.symbol));
    // include NONE (no rows at all -> NOT EXISTS covers them) plus <5y covered above
  }
  console.log(`symbols: ${list.length} ${arg.length ? "(explicit)" : "(under-5y listed stocks)"}`);
  const results = [];
  for (let i = 0; i < list.length; i++) {
    const sym = list[i];
    try {
      const res = await importSymbol(sym);
      results.push(res);
      console.log(`[${i + 1}/${list.length}] ${sym} ${JSON.stringify(res)}`);
    } catch (e) {
      console.log(`[${i + 1}/${list.length}] ${sym} ERROR ${e.message}`);
      results.push({ sym, note: "error:" + e.message });
    }
    await sleep(250);
  }
  const sum = (k) => results.reduce((a, r) => a + (Number(r[k]) || 0), 0);
  console.log(JSON.stringify({ processed: results.length, gained: results.filter((r) => r.insD > 0).length, noData: results.filter((r) => r.note === "sharehub-0").length, insertedDaily: sum("insD"), insertedStock: sum("insS") }));
  fs.writeFileSync(path.join(ROOT, "scripts", "_sharehub_direct_results.json"), JSON.stringify(results, null, 2));
}
main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
