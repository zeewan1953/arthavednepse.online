#!/usr/bin/env node
/**
 * ShareHub public history collector.
 *
 * Collects the data that sharehubnepal.com serves to anonymous visitors:
 *   - daily OHLCV (/data/api/v1/price-history)
 *   - dividends   (/data/api/v1/dividend)
 *
 * Writes only to data/historical_market.db. No existing app file or database
 * is opened. Restricted data (broker analysis, intraday candles, paid exports)
 * is not requested; those endpoints answer 401.
 *
 * Usage:
 *   node scripts/collect-sharehub-history.mjs --mode=ohlcv --symbols=NABIL,ADBL
 *   node scripts/collect-sharehub-history.mjs --mode=ohlcv --from=2024-01-01 --max-pages=80
 *   node scripts/collect-sharehub-history.mjs --mode=dividends
 *   node scripts/collect-sharehub-history.mjs --mode=brokers
 *
 * Options:
 *   --mode=ohlcv|dividends|brokers|all   default ohlcv
 *   --symbols=A,B,C                 default every symbol from the sitemap
 *   --from=YYYY-MM-DD               earliest date (server filter)
 *   --to=YYYY-MM-DD                 latest date
 *   --max-pages=N                   page cap per symbol (10 rows per page)
 *   --delay=ms                      pause between requests (default 350)
 *   --limit=N                       stop after N symbols (test runs)
 *   --fresh                         ignore the saved page cursor
 */
import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";

const ROOT = process.cwd();
const DB_FILE = path.join(ROOT, "data", "historical_market.db");
const BASE = "https://sharehubnepal.com";
const UA = "ActionNepseBot/1.0 (+local research; contact: project owner)";

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, "").split("=");
    return [k, v ?? true];
  }),
);

const MODE = String(args.mode ?? "ohlcv");
const DELAY = Math.max(150, Number(args.delay ?? 350));
const MAX_PAGES = args["max-pages"] ? Number(args["max-pages"]) : Infinity;
const LIMIT = args.limit ? Number(args.limit) : Infinity;
const FROM = args.from ? String(args.from) : null;
const TO = args.to ? String(args.to) : null;
const FRESH = Boolean(args.fresh);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ── database ── */

fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
const db = new Database(DB_FILE);
db.pragma("journal_mode = WAL");

db.exec(`
CREATE TABLE IF NOT EXISTS source_metadata (
  key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL
);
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
CREATE TABLE IF NOT EXISTS brokers (
  code TEXT PRIMARY KEY, name TEXT, tms_url TEXT, website TEXT, address TEXT,
  contacts TEXT, source TEXT NOT NULL, source_id TEXT, retrieved_at TEXT NOT NULL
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
`);

const now = () => new Date().toISOString();
const log = (level, message, subject = null) => {
  db.prepare("INSERT INTO collection_logs (at, level, job, subject, message) VALUES (?,?,?,?,?)").run(
    now(), level, MODE, subject, message,
  );
};
const meta = (key, value) =>
  db.prepare("INSERT INTO source_metadata (key, value, updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at")
    .run(key, String(value), now());

/* ── HTTP ── */

async function getJson(url, attempt = 1) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 25000);
  try {
    const res = await fetch(url, {
      headers: { "user-agent": UA, accept: "application/json" },
      signal: ac.signal,
    });
    if (res.status === 429 || res.status >= 500) throw new Error(`HTTP ${res.status}`);
    if (!res.ok) return { status: res.status, body: null };
    return { status: res.status, body: await res.json() };
  } catch (e) {
    if (attempt >= 3) throw e;
    await sleep(600 * attempt);
    return getJson(url, attempt + 1);
  } finally {
    clearTimeout(timer);
  }
}

/* ── symbols ── */

async function loadSymbols() {
  const res = await fetch(`${BASE}/data/api/v1/sitemap/company.xml`, { headers: { "user-agent": UA } });
  const xml = await res.text();
  const out = [];
  for (const m of xml.matchAll(/<loc>([^<]+)<\/loc>/g)) {
    const m2 = m[1].match(/\/company\/([^/]+)$/);
    if (m2) out.push(m2[1]);
  }
  return [...new Set(out)];
}

/* ── quality ── */

function checkBar(r) {
  const issues = [];
  if (!r.date || !/^\d{4}-\d{2}-\d{2}$/.test(r.date)) issues.push("bad_date");
  if (!(r.close > 0)) issues.push("close_not_positive");
  if (r.high != null && r.open != null && r.high < r.open) issues.push("high_lt_open");
  if (r.high != null && r.close != null && r.high < r.close) issues.push("high_lt_close");
  if (r.low != null && r.open != null && r.low > r.open) issues.push("low_gt_open");
  if (r.low != null && r.close != null && r.low > r.close) issues.push("low_gt_close");
  if (r.volume != null && r.volume < 0) issues.push("negative_volume");
  if (r.date > new Date().toISOString().slice(0, 10)) issues.push("future_date");
  return issues;
}

/* ── collectors ── */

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

function jobRow(job, subject) {
  return db.prepare("SELECT * FROM collection_jobs WHERE job=? AND subject=?").get(job, subject);
}
function saveJob(job, subject, patch) {
  const cur = jobRow(job, subject);
  const row = {
    cursor_page: 0, total_pages: null, rows_saved: 0, status: "running", last_error: null,
    started_at: now(), updated_at: now(), ...(cur ?? {}), ...patch,
  };
  db.prepare(`INSERT INTO collection_jobs (job,subject,cursor_page,total_pages,rows_saved,status,last_error,started_at,updated_at)
    VALUES (@job,@subject,@cursor_page,@total_pages,@rows_saved,@status,@last_error,@started_at,@updated_at)
    ON CONFLICT(job,subject) DO UPDATE SET cursor_page=excluded.cursor_page,total_pages=excluded.total_pages,
      rows_saved=excluded.rows_saved,status=excluded.status,last_error=excluded.last_error,updated_at=excluded.updated_at`)
    .run({ job, subject, ...row });
}

async function collectOhlcv(symbol) {
  let page = FRESH ? 1 : Math.max(1, (jobRow("ohlcv", symbol)?.cursor_page ?? 0) + 1);
  saveJob("ohlcv", symbol, { status: "running" });
  let saved = jobRow("ohlcv", symbol)?.rows_saved ?? 0;
  let pages = 0;

  while (page <= MAX_PAGES) {
    const qs = new URLSearchParams({ symbol, pageSize: "10", page: String(page) });
    if (FROM) qs.set("from", FROM);
    if (TO) qs.set("to", TO);
    const { status, body } = await getJson(`${BASE}/data/api/v1/price-history?${qs}`);
    if (status !== 200 || !body?.success) {
      saveJob("ohlcv", symbol, { status: "failed", last_error: `HTTP ${status}` });
      log("error", `price-history HTTP ${status} page ${page}`, symbol);
      return { saved: 0, pages: 0 };
    }
    const data = body.data;
    const totalPages = data.totalPages ?? 0;
    const rows = data.content ?? [];
    if (rows.length === 0) break;

    const insertMany = db.transaction((list) => {
      for (const r of list) {
        const issues = checkBar(r);
        insertBar.run({
          symbol,
          date: String(r.date).slice(0, 10),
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
        });
        if (issues.length) {
          db.prepare("INSERT INTO data_quality_reports (at,symbol,date,check_name,detail) VALUES (?,?,?,?,?)")
            .run(now(), symbol, String(r.date).slice(0, 10), issues.join(","), JSON.stringify(r).slice(0, 400));
        }
      }
    });
    insertMany(rows);
    saved += rows.length;
    pages++;
    saveJob("ohlcv", symbol, { cursor_page: page, total_pages: totalPages, rows_saved: saved });

    if (page >= totalPages) break;
    page++;
    await sleep(DELAY);
  }
  saveJob("ohlcv", symbol, { status: "ok" });
  return { saved, pages };
}

async function collectDividends(symbol) {
  let page = FRESH ? 1 : Math.max(1, (jobRow("dividend", symbol)?.cursor_page ?? 0) + 1);
  let n = 0;
  while (page <= MAX_PAGES) {
    const qs = new URLSearchParams({ symbol, pageSize: "10", page: String(page) });
    const { status, body } = await getJson(`${BASE}/data/api/v1/dividend?${qs}`);
    if (status !== 200 || !body?.success) {
      log("error", `dividend HTTP ${status} page ${page}`, symbol);
      saveJob("dividend", symbol, { status: "failed", last_error: `HTTP ${status}` });
      return n;
    }
    const d = body.data;
    for (const r of d.content ?? []) {
      insertDiv.run({
        symbol,
        announcement_date: r.announcementDate ? String(r.announcementDate).slice(0, 10) : "unknown",
        action: "dividend",
        fiscal_year: r.fiscalYear ?? null,
        bonus: r.bonus ?? null, cash: r.cash ?? null, total: r.total ?? null,
        book_closure_date: r.bookClosureDate ? String(r.bookClosureDate).slice(0, 10) : null,
        approved_date: r.approvedDate ? String(r.approvedDate).slice(0, 10) : null,
        agm_date: r.agmDate ? String(r.agmDate).slice(0, 10) : null,
        status: r.status ?? null,
        source: "sharehubnepal.com/data/api/v1/dividend",
        source_id: r.id != null ? String(r.id) : null,
        retrieved_at: now(),
      });
      n++;
    }
    saveJob("dividend", symbol, { cursor_page: page, total_pages: d.totalPages ?? 1, status: "running" });
    if (page >= (d.totalPages ?? 1)) break;
    page++;
    await sleep(DELAY);
  }
  saveJob("dividend", symbol, { status: "ok" });
  return n;
}

async function collectBrokers() {
  const upsert = db.prepare(`INSERT INTO brokers (code,name,tms_url,website,address,contacts,source,source_id,retrieved_at)
    VALUES (?,?,?,?,?,?,?,?,?)
    ON CONFLICT(code) DO UPDATE SET name=excluded.name,tms_url=excluded.tms_url,website=excluded.website,
      address=excluded.address,contacts=excluded.contacts,retrieved_at=excluded.retrieved_at`);
  let page = 1;
  let n = 0;
  let totalPages = 1;
  do {
    const { status, body } = await getJson(`${BASE}/data/api/v1/broker?pageSize=10&page=${page}`);
    if (status !== 200 || !body?.success) {
      log("error", `broker HTTP ${status} page ${page}`);
      break;
    }
    const d = body.data;
    totalPages = d.totalPages ?? 1;
    for (const b of d.content ?? []) {
      upsert.run(
        String(b.code ?? b.id), b.name ?? null, b.tmsUrl ?? null, b.website ?? null, b.address ?? null,
        JSON.stringify(b.brokerContacts ?? []),
        "sharehubnepal.com/data/api/v1/broker",
        b.id != null ? String(b.id) : null, now(),
      );
      n++;
    }
    saveJob("broker", "all", { cursor_page: page, total_pages: totalPages, rows_saved: n, status: "running" });
    page++;
    if (page <= totalPages) await sleep(DELAY);
  } while (page <= totalPages);
  saveJob("broker", "all", { cursor_page: totalPages, total_pages: totalPages, rows_saved: n, status: "ok" });
  return n;
}

/* ── main ── */

async function main() {
  meta("collector", "sharehub public price-history + dividend");
  meta("last_run_started", now());

  let symbols = String(args.symbols ?? "")
    .split(",").map((s) => s.trim().toUpperCase()).filter(Boolean);
  if (symbols.length === 0) {
    symbols = await loadSymbols();
    log("info", `sitemap symbols: ${symbols.length}`);
  }
  symbols = symbols.slice(0, LIMIT);

  const upsertSymbol = db.prepare(`INSERT INTO symbols (symbol,name,type,source,retrieved_at) VALUES (?,?,?,?,?)
    ON CONFLICT(symbol) DO UPDATE SET retrieved_at=excluded.retrieved_at`);
  for (const s of symbols) upsertSymbol.run(s, null, "daily", "sharehubnepal.com sitemap", now());

  if (MODE === "brokers") {
    const n = await collectBrokers();
    meta("last_run_finished", now());
    console.log(JSON.stringify({ database: DB_FILE, brokers: n }));
    return;
  }

  let totalRows = 0;
  let done = 0;
  for (const symbol of symbols) {
    done++;
    if (MODE === "ohlcv" || MODE === "all") {
      const r = await collectOhlcv(symbol);
      totalRows += r.saved;
      console.log(`[${done}/${symbols.length}] ${symbol} bars=${r.saved} pages=${r.pages}`);
    }
    if (MODE === "dividends" || MODE === "all") {
      const n = await collectDividends(symbol);
      totalRows += n;
      console.log(`[${done}/${symbols.length}] ${symbol} dividends=${n}`);
      await sleep(DELAY);
    }
  }
  meta("last_run_finished", now());
  meta("last_run_rows", totalRows);
  console.log(JSON.stringify({ database: DB_FILE, symbols: symbols.length, rows: totalRows }));
}

main().catch((e) => {
  log("fatal", String(e?.stack ?? e));
  console.error(e);
  process.exitCode = 1;
});
