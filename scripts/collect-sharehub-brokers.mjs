#!/usr/bin/env node
/**
 * ShareHub broker data collector (isolated).
 *
 * Writes only to data/broker_history.db.
 * What is public: the broker directory (code, name, address, TMS URL, contacts).
 * What is not public: broker buy/sell analysis, broker history, per-broker
 * trade detail. Those endpoints answer 401 and are only recorded as blocked,
 * never bypassed.
 *
 * Usage:
 *   node scripts/collect-sharehub-brokers.mjs
 *   node scripts/collect-sharehub-brokers.mjs --delay=300
 */
import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";

const ROOT = process.cwd();
const DB_FILE = path.join(ROOT, "data", "broker_history.db");
const BASE = "https://sharehubnepal.com";
const UA = "ActionNepseBot/1.0 (+local research)";

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, "").split("=");
    return [k, v ?? true];
  }),
);
const DELAY = Math.max(150, Number(args.delay ?? 300));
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
CREATE TABLE IF NOT EXISTS collection_jobs (
  job TEXT NOT NULL, subject TEXT NOT NULL, cursor_page INTEGER DEFAULT 0,
  total_pages INTEGER, rows_saved INTEGER DEFAULT 0, status TEXT NOT NULL,
  last_error TEXT, started_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  PRIMARY KEY (job, subject)
);
CREATE TABLE IF NOT EXISTS collection_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, level TEXT NOT NULL,
  message TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS access_checks (
  id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, url TEXT NOT NULL,
  http_status INTEGER NOT NULL, available INTEGER NOT NULL, note TEXT
);
-- Ready for the paid endpoints, empty until a licence exists.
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
CREATE TABLE IF NOT EXISTS source_metadata (
  key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL
);
`);

const log = (level, message) =>
  db.prepare("INSERT INTO collection_logs (at,level,message) VALUES (?,?,?)").run(now(), level, message);

async function get(url, attempt = 1) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), 25000);
  try {
    const res = await fetch(url, { headers: { "user-agent": UA }, signal: ac.signal });
    const text = await res.text();
    return { status: res.status, text };
  } catch (e) {
    if (attempt >= 3) throw e;
    await sleep(500 * attempt);
    return get(url, attempt + 1);
  } finally {
    clearTimeout(t);
  }
}

function accessCheck(url, status, note) {
  db.prepare("INSERT INTO access_checks (at,url,http_status,available,note) VALUES (?,?,?,?,?)")
    .run(now(), url, status, status === 200 ? 1 : 0, note ?? null);
}

async function collectDirectory() {
  const upsert = db.prepare(`INSERT INTO brokers
    (code,name,tms_url,website,address,contacts,image_url,source_id,source,retrieved_at)
    VALUES (?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(code) DO UPDATE SET name=excluded.name,tms_url=excluded.tms_url,
      website=excluded.website,address=excluded.address,contacts=excluded.contacts,
      image_url=excluded.image_url,retrieved_at=excluded.retrieved_at`);
  let page = 1, totalPages = 1, rows = 0;
  do {
    const { status, text } = await get(`${BASE}/data/api/v1/broker?pageSize=10&page=${page}`);
    accessCheck(`${BASE}/data/api/v1/broker?page=${page}`, status, "broker directory");
    if (status !== 200) {
      log("error", `broker directory HTTP ${status} page ${page}`);
      break;
    }
    const d = JSON.parse(text).data;
    totalPages = d.totalPages ?? 1;
    for (const b of d.content ?? []) {
      upsert.run(
        String(b.code ?? b.id), b.name ?? null, b.tmsUrl ?? null, b.website ?? null,
        b.address ?? null, JSON.stringify(b.brokerContacts ?? []), b.imageUrl ?? null,
        b.id != null ? String(b.id) : null, `${BASE}/data/api/v1/broker`, now(),
      );
      rows++;
    }
    db.prepare(`INSERT INTO collection_jobs (job,subject,cursor_page,total_pages,rows_saved,status,started_at,updated_at)
      VALUES ('directory','all',?,?,?,'running',?,?)
      ON CONFLICT(job,subject) DO UPDATE SET cursor_page=excluded.cursor_page,
        total_pages=excluded.total_pages,rows_saved=excluded.rows_saved,updated_at=excluded.updated_at`)
      .run(page, totalPages, rows, now(), now());
    page++;
    if (page <= totalPages) await sleep(DELAY);
  } while (page <= totalPages);
  db.prepare(`UPDATE collection_jobs SET status='ok', updated_at=? WHERE job='directory' AND subject='all'`).run(now());
  return rows;
}

async function recordBlocked() {
  const probes = [
    `${BASE}/data/api/v1/floorsheet-analysis/stockwise-broker-analysis/NABIL?duration=1D`,
    `${BASE}/data/api/v1/broker/1`,
    `${BASE}/data/api/v1/broker/58`,
  ];
  for (const url of probes) {
    const { status } = await get(url);
    accessCheck(url, status, status === 401 ? "paid licence required" : "not public");
    await sleep(DELAY);
  }
}

const rows = await collectDirectory();
await recordBlocked();
const stats = {
  database: DB_FILE,
  brokers: db.prepare("SELECT COUNT(*) n FROM brokers").get().n,
  accessChecks: db.prepare("SELECT COUNT(*) n FROM access_checks").get().n,
  directoryRows: rows,
};
db.prepare("INSERT INTO source_metadata (key,value,updated_at) VALUES ('last_run',?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at")
  .run(now(), now());
console.log(JSON.stringify(stats));
