#!/usr/bin/env node
/**
 * ShareHub full-history collector (batch-aware, verified).
 *
 * Writes only to data/historical_market.db.
 * - Symbol list comes from the live sitemap every run (662 today, not a fixed 651).
 * - pageSize is fixed at 10 by the server, so full history for NABIL is 341 pages.
 * - Passes are chunked: --batch-size / --batch-index split the list, so each run
 *   stays bounded and can be resumed later. collection_jobs keeps the cursor.
 * - After the symbol stops, final page requests are re-made once (--verify):
 *   saved page count must equal the server totalItems for that symbol.
 *
 * Usage:
 *   node scripts/collect-sharehub-history2.mjs --batch-size=55 --batch-index=0 --delay=250
 *   node scripts/collect-sharehub-history2.mjs --symbols=NABIL,ADBL
 *   node scripts/collect-sharehub-history2.mjs --verify-only --symbols=NABIL
 */
import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";

const ROOT = process.cwd();
const DB_FILE = path.join(ROOT, "data", "historical_market.db");
const BASE = "https://sharehubnepal.com";
const UA = "ActionNepseBot/1.0 (+local research)";

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, "").split("=");
    return [k, v ?? true];
  }),
);
const DELAY = Math.max(120, Number(args.delay ?? 250));
const BATCH_SIZE = args["batch-size"] ? Number(args["batch-size"]) : Infinity;
const BATCH_INDEX = args["batch-index"] ? Number(args["batch-index"]) : 0;
const VERIFY_ONLY = Boolean(args["verify-only"]);
const FRESH = Boolean(args.fresh);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => new Date().toISOString();

fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
const db = new Database(DB_FILE);
db.pragma("journal_mode = WAL");
db.exec(`
CREATE TABLE IF NOT EXISTS symbols (
  symbol TEXT PRIMARY KEY, name TEXT, type TEXT,
  source TEXT NOT NULL, retrieved_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS historical_ohlcv (
  symbol TEXT NOT NULL, date TEXT NOT NULL,
  open REAL, high REAL, low REAL, close REAL,
  volume INTEGER, turnover REAL, transactions INTEGER,
  average_price REAL, change REAL, change_percent REAL,
  source TEXT NOT NULL, source_id TEXT, retrieved_at TEXT NOT NULL,
  quality_status TEXT NOT NULL DEFAULT 'ok',
  PRIMARY KEY (symbol, date)
);
CREATE INDEX IF NOT EXISTS idx_ohlcv_date ON historical_ohlcv (date);
CREATE INDEX IF NOT EXISTS idx_ohlcv_symbol ON historical_ohlcv (symbol);
CREATE TABLE IF NOT EXISTS corporate_actions (
  symbol TEXT NOT NULL, announcement_date TEXT NOT NULL, action TEXT NOT NULL,
  fiscal_year TEXT, bonus REAL, cash REAL, total REAL,
  book_closure_date TEXT, approved_date TEXT, agm_date TEXT,
  status TEXT, source TEXT NOT NULL, source_id TEXT, retrieved_at TEXT NOT NULL,
  UNIQUE (symbol, announcement_date, action, fiscal_year)
);
CREATE TABLE IF NOT EXISTS collection_jobs (
  job TEXT NOT NULL, subject TEXT NOT NULL,
  cursor_page INTEGER NOT NULL DEFAULT 0, total_pages INTEGER,
  rows_saved INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL, last_error TEXT,
  started_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  PRIMARY KEY (job, subject)
);
CREATE TABLE IF NOT EXISTS collection_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL, level TEXT NOT NULL, job TEXT, subject TEXT, message TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS data_quality_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL, symbol TEXT, date TEXT, check_name TEXT NOT NULL, detail TEXT
);
CREATE TABLE IF NOT EXISTS symbol_verification (
  symbol TEXT PRIMARY KEY,
  server_total_items INTEGER NOT NULL,
  server_total_pages INTEGER NOT NULL,
  db_rows INTEGER NOT NULL,
  db_min_date TEXT, db_max_date TEXT,
  match INTEGER NOT NULL,
  checked_at TEXT NOT NULL
);
`);

const log = (level, message, subject = null) =>
  db.prepare("INSERT INTO collection_logs (at,level,job,subject,message) VALUES (?,?,?,?,?)")
    .run(now(), level, "history2", subject, message);

async function getJson(url, attempt = 1) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), 25000);
  try {
    const res = await fetch(url, { headers: { "user-agent": UA, accept: "application/json" }, signal: ac.signal });
    if (res.status === 429 || res.status >= 500) throw new Error(`HTTP ${res.status}`);
    if (!res.ok) return { status: res.status, body: null };
    return { status: res.status, body: await res.json() };
  } catch (e) {
    if (attempt >= 3) throw e;
    await sleep(600 * attempt);
    return getJson(url, attempt + 1);
  } finally {
    clearTimeout(t);
  }
}

async function loadSymbols() {
  const res = await fetch(`${BASE}/data/api/v1/sitemap/company.xml`, { headers: { "user-agent": UA } });
  const xml = await res.text();
  const out = new Set();
  for (const m of xml.matchAll(/<loc>([^<]+)<\/loc>/g)) {
    const m2 = m[1].match(/\/company\/([^/]+)$/);
    if (m2) out.add(m2[1]);
  }
  return [...out].sort();
}

function checkBar(r) {
  const issues = [];
  if (!r.date || !/^\d{4}-\d{2}-\d{2}$/.test(String(r.date).slice(0, 10))) issues.push("bad_date");
  if (!(r.close > 0)) issues.push("close_not_positive");
  if (r.high != null && r.open != null && r.high < r.open) issues.push("high_lt_open");
  if (r.high != null && r.close != null && r.high < r.close) issues.push("high_lt_close");
  if (r.low != null && r.open != null && r.low > r.open) issues.push("low_gt_open");
  if (r.low != null && r.close != null && r.low > r.close) issues.push("low_gt_close");
  if (r.volume != null && r.volume < 0) issues.push("negative_volume");
  if (String(r.date).slice(0, 10) > new Date().toISOString().slice(0, 10)) issues.push("future_date");
  return issues;
}

const insertBar = db.prepare(`
INSERT INTO historical_ohlcv
(symbol,date,open,high,low,close,volume,turnover,transactions,average_price,change,change_percent,source,source_id,retrieved_at,quality_status)
VALUES (@symbol,@date,@open,@high,@low,@close,@volume,@turnover,@transactions,@average_price,@change,@change_percent,@source,@source_id,@retrieved_at,@quality_status)
ON CONFLICT(symbol,date) DO NOTHING`);
const insertDiv = db.prepare(`
INSERT INTO corporate_actions
(symbol,announcement_date,action,fiscal_year,bonus,cash,total,book_closure_date,approved_date,agm_date,status,source,source_id,retrieved_at)
VALUES (@symbol,@announcement_date,@action,@fiscal_year,@bonus,@cash,@total,@book_closure_date,@approved_date,@agm_date,@status,@source,@source_id,@retrieved_at)
ON CONFLICT(symbol,announcement_date,action,fiscal_year) DO NOTHING`);
const jobRow = (job, subject) =>
  db.prepare("SELECT * FROM collection_jobs WHERE job=? AND subject=?").get(job, subject);
function saveJob(job, subject, patch) {
  const cur = jobRow(job, subject) ?? {};
  const row = {
    cursor_page: 0, total_pages: null, rows_saved: 0, status: "running", last_error: null,
    started_at: now(), updated_at: now(), ...cur, ...patch,
    job, subject, updated_at: now(),
  };
  db.prepare(`INSERT INTO collection_jobs (job,subject,cursor_page,total_pages,rows_saved,status,last_error,started_at,updated_at)
    VALUES (@job,@subject,@cursor_page,@total_pages,@rows_saved,@status,@last_error,@started_at,@updated_at)
    ON CONFLICT(job,subject) DO UPDATE SET cursor_page=excluded.cursor_page,total_pages=excluded.total_pages,
      rows_saved=excluded.rows_saved,status=excluded.status,last_error=excluded.last_error,updated_at=excluded.updated_at`)
    .run(row);
}

function toBar(symbol, r) {
  const issues = checkBar(r);
  return {
    row: {
      symbol, date: String(r.date).slice(0, 10),
      open: r.open ?? null, high: r.high ?? null, low: r.low ?? null, close: r.close ?? null,
      volume: Number.isFinite(r.volume) ? r.volume : null,
      turnover: Number.isFinite(r.turnover) ? r.turnover : null,
      transactions: Number.isFinite(r.transactions) ? r.transactions : null,
      average_price: Number.isFinite(r.averageTradedPrice) && r.averageTradedPrice > 0 ? r.averageTradedPrice : null,
      change: Number.isFinite(r.change) ? r.change : null,
      change_percent: Number.isFinite(r.changePercent) ? r.changePercent : null,
      source: "sharehubnepal.com/data/api/v1/price-history",
      source_id: r.id != null ? String(r.id) : null,
      retrieved_at: now(),
      quality_status: issues.length ? "flagged" : "ok",
    },
    issues,
    raw: r,
  };
}

async function collectOhlcvFull(symbol) {
  let page = FRESH ? 1 : Math.max(1, (jobRow("ohlcv2", symbol)?.cursor_page ?? 0) + 1);
  let saved = jobRow("ohlcv2", symbol)?.rows_saved ?? 0;
  saveJob("ohlcv2", symbol, { status: "running" });
  let serverTotalItems = null;
  let serverTotalPages = null;

  const writePage = db.transaction((list) => {
    for (const { row, issues, raw } of list) {
      insertBar.run(row);
      if (issues.length) {
        db.prepare("INSERT INTO data_quality_reports (at,symbol,date,check_name,detail) VALUES (?,?,?,?,?)")
          .run(now(), symbol, row.date, issues.join(","), JSON.stringify(raw).slice(0, 400));
      }
    }
  });

  while (true) {
    const { status, body } = await getJson(
      `${BASE}/data/api/v1/price-history?symbol=${encodeURIComponent(symbol)}&pageSize=10&page=${page}`,
    );
    if (status !== 200 || !body?.success) {
      saveJob("ohlcv2", symbol, { status: "failed", last_error: `HTTP ${status} page ${page}` });
      log("error", `price-history HTTP ${status} page ${page}`, symbol);
      return { ok: false, saved, serverTotalItems, serverTotalPages };
    }
    const d = body.data;
    serverTotalItems = d.totalItems ?? 0;
    serverTotalPages = d.totalPages ?? 0;
    const rows = (d.content ?? []).map((r) => toBar(symbol, r));
    if (rows.length) writePage(rows);
    saved += rows.length;
    saveJob("ohlcv2", symbol, { cursor_page: page, total_pages: serverTotalPages, rows_saved: saved });
    if (page >= serverTotalPages || rows.length === 0) break;
    page++;
    await sleep(DELAY);
  }
  saveJob("ohlcv2", symbol, { status: "ok", cursor_page: serverTotalPages ?? page, total_pages: serverTotalPages, rows_saved: saved });
  return { ok: true, saved, serverTotalItems, serverTotalPages };
}

async function collectDividendsFull(symbol) {
  let page = FRESH ? 1 : Math.max(1, (jobRow("dividend2", symbol)?.cursor_page ?? 0) + 1);
  let n = jobRow("dividend2", symbol)?.rows_saved ?? 0;
  while (true) {
    const { status, body } = await getJson(
      `${BASE}/data/api/v1/dividend?symbol=${encodeURIComponent(symbol)}&pageSize=10&page=${page}`,
    );
    if (status !== 200 || !body?.success) {
      saveJob("dividend2", symbol, { status: "failed", last_error: `HTTP ${status} page ${page}` });
      return n;
    }
    const d = body.data;
    for (const r of d.content ?? []) {
      insertDiv.run({
        symbol,
        announcement_date: r.announcementDate ? String(r.announcementDate).slice(0, 10) : "unknown",
        action: "dividend", fiscal_year: r.fiscalYear ?? null,
        bonus: r.bonus ?? null, cash: r.cash ?? null, total: r.total ?? null,
        book_closure_date: r.bookClosureDate ? String(r.bookClosureDate).slice(0, 10) : null,
        approved_date: r.approvedDate ? String(r.approvedDate).slice(0, 10) : null,
        agm_date: r.agmDate ? String(r.agmDate).slice(0, 10) : null,
        status: r.status ?? null,
        source: "sharehubnepal.com/data/api/v1/dividend",
        source_id: r.id != null ? String(r.id) : null, retrieved_at: now(),
      });
      n++;
    }
    saveJob("dividend2", symbol, { cursor_page: page, total_pages: d.totalPages ?? 1, rows_saved: n });
    if (page >= (d.totalPages ?? 1) || (d.content ?? []).length === 0) break;
    page++;
    await sleep(DELAY);
  }
  saveJob("dividend2", symbol, { status: "ok" });
  return n;
}

function verify(symbol, serverTotalItems, serverTotalPages) {
  const agg = db.prepare("SELECT COUNT(*) n, MIN(date) mn, MAX(date) mx FROM historical_ohlcv WHERE symbol=?").get(symbol);
  const match = serverTotalItems != null && agg.n === serverTotalItems ? 1 : 0;
  db.prepare(`INSERT INTO symbol_verification (symbol,server_total_items,server_total_pages,db_rows,db_min_date,db_max_date,match,checked_at)
    VALUES (?,?,?,?,?,?,?,?)
    ON CONFLICT(symbol) DO UPDATE SET server_total_items=excluded.server_total_items,server_total_pages=excluded.server_total_pages,
      db_rows=excluded.db_rows,db_min_date=excluded.db_min_date,db_max_date=excluded.db_max_date,match=excluded.match,checked_at=excluded.checked_at`)
    .run(symbol, serverTotalItems ?? 0, serverTotalPages ?? 0, agg.n, agg.mn, agg.mx, match, now());
  return { dbRows: agg.n, min: agg.mn, max: agg.mx, match };
}

async function serverTotals(symbol) {
  const { status, body } = await getJson(
    `${BASE}/data/api/v1/price-history?symbol=${encodeURIComponent(symbol)}&pageSize=10&page=1`,
  );
  if (status !== 200 || !body?.success) return { items: null, pages: null };
  return { items: body.data.totalItems ?? 0, pages: body.data.totalPages ?? 0 };
}

async function main() {
  let symbols = String(args.symbols ?? "").split(",").map((s) => s.trim().toUpperCase()).filter(Boolean);
  if (!symbols.length) symbols = await loadSymbols();
  const total = symbols.length;
  if (Number.isFinite(BATCH_SIZE)) {
    const from = BATCH_INDEX * BATCH_SIZE;
    symbols = symbols.slice(from, from + BATCH_SIZE);
  }
  console.log(JSON.stringify({ sitemapTotal: total, batchIndex: BATCH_INDEX, inBatch: symbols.length, first: symbols[0], last: symbols[symbols.length - 1] }));

  const upsertSymbol = db.prepare(`INSERT INTO symbols (symbol,name,type,source,retrieved_at) VALUES (?,?,?,?,?)
    ON CONFLICT(symbol) DO UPDATE SET retrieved_at=excluded.retrieved_at`);
  for (const s of symbols) upsertSymbol.run(s, null, "daily", "sharehubnepal.com sitemap", now());

  let done = 0, matched = 0, zeroServer = 0;
  for (const symbol of symbols) {
    done++;
    if (VERIFY_ONLY) {
      const t = await serverTotals(symbol);
      const v = verify(symbol, t.items, t.pages);
      if (t.items === 0) zeroServer++;
      if (v.match) matched++;
      console.log(`[verify ${done}/${symbols.length}] ${symbol} server=${t.items} db=${v.dbRows} ${v.min}..${v.max} match=${v.match}`);
      await sleep(DELAY);
      continue;
    }
    const r = await collectOhlcvFull(symbol);
    const divs = await collectDividendsFull(symbol);
    const t = { items: r.serverTotalItems, pages: r.serverTotalPages };
    const v = r.ok ? verify(symbol, t.items, t.pages) : { dbRows: -1, min: null, max: null, match: 0 };
    if (t.items === 0) zeroServer++;
    if (v.match) matched++;
    console.log(`[${done}/${symbols.length}] ${symbol} server=${t.items} db=${v.dbRows} ${v.min}..${v.max} divs=${divs} ok=${r.ok} match=${v.match}`);
    log(r.ok ? "info" : "error", `${symbol} server=${t.items} db=${v.dbRows} divs=${divs}`, symbol);
    await sleep(DELAY);
  }
  console.log(JSON.stringify({ batch: BATCH_INDEX, processed: symbols.length, matched, zeroServerRows: zeroServer }));
}

main().catch((e) => {
  log("fatal", String(e?.stack ?? e));
  console.error(e);
  process.exitCode = 1;
});
