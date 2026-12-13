#!/usr/bin/env node
/**
 * Broker analysis collector (isolated database: data/broker_history.db).
 *
 * Source 1 (works, no ShareHub licence needed): the app's own live floorsheet
 *   GET http://127.0.0.1:3000/api/floorsheet?symbol={sym}&size=200
 *   returns trade-by-trade rows with buyer/seller broker, qty, rate, amount.
 * Source 2 (blocked): ShareHub stockwise broker analysis -> HTTP 401.
 *   Probed once per run and recorded in access_checks. Never bypassed.
 *
 * Writes only data/broker_history.db. Reads data/darisir.db never.
 *
 * Usage:
 *   node scripts/collect-broker-analysis.mjs
 *   node scripts/collect-broker-analysis.mjs --symbols=NABIL,ADBL,NICL
 *   node scripts/collect-broker-analysis.mjs --size=500 --delay=200
 */
import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";

const ROOT = process.cwd();
const DB_FILE = path.join(ROOT, "data", "broker_history.db");
const APP = process.env.APP_BASE ?? "http://127.0.0.1:3000";
const SH = "https://sharehubnepal.com";
const UA = "ActionNepseBot/1.0 (+local research)";

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, "").split("=");
    return [k, v ?? true];
  }),
);
const DELAY = Math.max(120, Number(args.delay ?? 250));
const SIZE = Math.min(1000, Math.max(10, Number(args.size ?? 500)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => new Date().toISOString();

fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
const db = new Database(DB_FILE);
db.pragma("journal_mode = WAL");
db.exec(`
CREATE TABLE IF NOT EXISTS brokers (
  code TEXT PRIMARY KEY, name TEXT, tms_url TEXT, website TEXT, address TEXT,
  contacts TEXT, image_url TEXT, source_id TEXT,
  source TEXT NOT NULL, retrieved_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS access_checks (
  id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, url TEXT NOT NULL,
  http_status INTEGER NOT NULL, available INTEGER NOT NULL, note TEXT
);
CREATE TABLE IF NOT EXISTS broker_daily_summary (
  broker_code TEXT NOT NULL, trade_date TEXT NOT NULL,
  buy_volume INTEGER, sell_volume INTEGER, buy_turnover REAL, sell_turnover REAL,
  net_turnover REAL, transactions INTEGER,
  source TEXT NOT NULL, retrieved_at TEXT NOT NULL,
  PRIMARY KEY (broker_code, trade_date)
);
CREATE TABLE IF NOT EXISTS broker_stock_activity (
  broker_code TEXT NOT NULL, trade_date TEXT NOT NULL, symbol TEXT NOT NULL,
  buy_volume INTEGER, sell_volume INTEGER, buy_turnover REAL, sell_turnover REAL,
  buy_transactions INTEGER, sell_transactions INTEGER,
  source TEXT NOT NULL, retrieved_at TEXT NOT NULL,
  PRIMARY KEY (broker_code, trade_date, symbol)
);
CREATE TABLE IF NOT EXISTS broker_transactions (
  trade_date TEXT NOT NULL, contract_id TEXT NOT NULL,
  symbol TEXT, buyer_broker TEXT, seller_broker TEXT,
  quantity INTEGER, rate REAL, amount REAL,
  source TEXT NOT NULL, retrieved_at TEXT NOT NULL,
  PRIMARY KEY (trade_date, contract_id)
);
CREATE TABLE IF NOT EXISTS collection_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, level TEXT NOT NULL, message TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS source_metadata (
  key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL
);
`);

const log = (level, message) =>
  db.prepare("INSERT INTO collection_logs (at,level,message) VALUES (?,?,?)").run(now(), level, message);

async function probeShareHub(symbol) {
  const url = `${SH}/data/api/v1/floorsheet-analysis/stockwise-broker-analysis/${symbol}?duration=1D`;
  try {
    const res = await fetch(url, { headers: { "user-agent": UA } });
    db.prepare("INSERT INTO access_checks (at,url,http_status,available,note) VALUES (?,?,?,?,?)")
      .run(now(), url, res.status, res.status === 200 ? 1 : 0,
        res.status === 401 ? "paid licence required" : "not public");
    return res.status;
  } catch (e) {
    log("error", `sharehub probe failed: ${e.message}`);
    return 0;
  }
}

async function loadSymbols() {
  const res = await fetch(`${SH}/data/api/v1/sitemap/company.xml`, { headers: { "user-agent": UA } });
  const xml = await res.text();
  const out = new Set();
  for (const m of xml.matchAll(/<loc>([^<]+)<\/loc>/g)) {
    const m2 = m[1].match(/\/company\/([^/]+)$/);
    if (m2) out.add(m2[1]);
  }
  return [...out].sort();
}

async function fetchFloorsheet(symbol) {
  const url = `${APP}/api/floorsheet?symbol=${encodeURIComponent(symbol)}&size=${SIZE}`;
  const res = await fetch(url, { headers: { "user-agent": UA } });
  if (!res.ok) throw new Error(`app floorsheet HTTP ${res.status} ${symbol}`);
  const body = await res.json();
  return body?.floorsheets?.content ?? body?.content ?? [];
}

const insertTx = db.prepare(`INSERT INTO broker_transactions
  (trade_date,contract_id,symbol,buyer_broker,seller_broker,quantity,rate,amount,source,retrieved_at)
  VALUES (?,?,?,?,?,?,?,?,?,?)
  ON CONFLICT(trade_date,contract_id) DO NOTHING`);

async function main() {
  let symbols = String(args.symbols ?? "").split(",").map((s) => s.trim().toUpperCase()).filter(Boolean);
  if (!symbols.length) symbols = await loadSymbols();

  const sharehubStatus = await probeShareHub(symbols[0] ?? "NABIL");
  log("info", `sharehub stockwise-broker-analysis HTTP ${sharehubStatus} (recorded, not bypassed)`);

  const symbolsWithTrades = new Set();
  let totalTx = 0;
  const perSymbol = [];
  for (const symbol of symbols) {
    let rows = [];
    try {
      rows = await fetchFloorsheet(symbol);
    } catch (e) {
      log("error", `${symbol}: ${e.message}`);
      await sleep(DELAY);
      continue;
    }
    if (rows.length) symbolsWithTrades.add(symbol);
    const write = db.transaction((list) => {
      for (const r of list) {
        const date = (r.businessDate ?? "").slice(0, 10);
        if (!date || r.contractId == null) continue;
        insertTx.run(
          date, String(r.contractId), symbol,
          r.buyerMemberId ?? null, r.sellerMemberId ?? null,
          Number.isFinite(r.contractQuantity) ? Math.trunc(r.contractQuantity) : null,
          Number.isFinite(r.contractRate) ? r.contractRate : null,
          Number.isFinite(r.contractAmount) ? r.contractAmount : null,
          `${APP}/api/floorsheet`, now(),
        );
        totalTx++;
      }
    });
    if (rows.length) write(rows);
    perSymbol.push({ symbol, rows: rows.length });
    await sleep(DELAY);
  }

  // Rebuild daily + per-stock summaries from what this DB now holds.
  const dates = db.prepare("SELECT DISTINCT trade_date FROM broker_transactions").all().map((r) => r.trade_date);
  const delDay = db.prepare("DELETE FROM broker_daily_summary WHERE trade_date=?");
  const delStock = db.prepare("DELETE FROM broker_stock_activity WHERE trade_date=?");
  const insDay = db.prepare(`INSERT INTO broker_daily_summary
    (broker_code,trade_date,buy_volume,sell_volume,buy_turnover,sell_turnover,net_turnover,transactions,source,retrieved_at)
    VALUES (?,?,?,?,?,?,?,?,?,?)`);
  const insStock = db.prepare(`INSERT INTO broker_stock_activity
    (broker_code,trade_date,symbol,buy_volume,sell_volume,buy_turnover,sell_turnover,buy_transactions,sell_transactions,source,retrieved_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`);
  const src = `${APP}/api/floorsheet (aggregated)`;
  for (const date of dates) {
    delDay.run(date);
    delStock.run(date);
    const buys = db.prepare(`SELECT buyer_broker code, SUM(quantity) q, SUM(amount) amt, COUNT(*) n
      FROM broker_transactions WHERE trade_date=? GROUP BY buyer_broker`).all(date);
    const sells = db.prepare(`SELECT seller_broker code, SUM(quantity) q, SUM(amount) amt, COUNT(*) n
      FROM broker_transactions WHERE trade_date=? GROUP BY seller_broker`).all(date);
    const codes = new Set([...buys.map((b) => b.code), ...sells.map((s) => s.code)]);
    const byCode = (list) => Object.fromEntries(list.map((x) => [x.code, x]));
    const bMap = byCode(buys), sMap = byCode(sells);
    for (const code of codes) {
      if (!code) continue;
      const b = bMap[code], s = sMap[code];
      insDay.run(code, date, b?.q ?? 0, s?.q ?? 0, b?.amt ?? 0, s?.amt ?? 0,
        (b?.amt ?? 0) - (s?.amt ?? 0), (b?.n ?? 0) + (s?.n ?? 0), src, now());
    }
    const bStock = db.prepare(`SELECT buyer_broker code, symbol, SUM(quantity) q, SUM(amount) amt, COUNT(*) n
      FROM broker_transactions WHERE trade_date=? GROUP BY buyer_broker, symbol`).all(date);
    const sStock = db.prepare(`SELECT seller_broker code, symbol, SUM(quantity) q, SUM(amount) amt, COUNT(*) n
      FROM broker_transactions WHERE trade_date=? GROUP BY seller_broker, symbol`).all(date);
    const smap = Object.fromEntries(sStock.map((x) => [`${x.code}|${x.symbol}`, x]));
    const seen = new Set();
    for (const b of bStock) {
      const k = `${b.code}|${b.symbol}`;
      seen.add(k);
      const s = smap[k];
      insStock.run(b.code, date, b.symbol, b.q, s?.q ?? 0, b.amt, s?.amt ?? 0, b.n, s?.n ?? 0, src, now());
    }
    for (const s of sStock) {
      const k = `${s.code}|${s.symbol}`;
      if (seen.has(k) || !s.code) continue;
      insStock.run(s.code, date, s.symbol, 0, s.q, 0, s.amt, 0, s.n, src, now());
    }
  }

  const stats = {
    database: DB_FILE,
    symbolsTried: symbols.length,
    symbolsWithTrades: symbolsWithTrades.size,
    transactionsSeen: totalTx,
    inDb: {
      transactions: db.prepare("SELECT COUNT(*) n FROM broker_transactions").get().n,
      dailySummary: db.prepare("SELECT COUNT(*) n FROM broker_daily_summary").get().n,
      stockActivity: db.prepare("SELECT COUNT(*) n FROM broker_stock_activity").get().n,
      dates: db.prepare("SELECT COUNT(DISTINCT trade_date) n FROM broker_transactions").get().n,
    },
    sharehubBrokerAnalysisHttp: sharehubStatus,
  };
  const metaSet = db.prepare("INSERT INTO source_metadata (key,value,updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at");
  metaSet.run("last_run", now(), now());
  metaSet.run("broker_analysis_symbols", String(stats.symbolsWithTrades), now());
  console.log(JSON.stringify(stats));
  log("info", `done: ${JSON.stringify(stats)}`);
}

main().catch((e) => {
  log("fatal", String(e?.stack ?? e));
  console.error(e);
  process.exitCode = 1;
});
