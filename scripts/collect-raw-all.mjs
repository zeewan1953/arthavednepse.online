#!/usr/bin/env node
/**
 * Raw-data collector — pulls REAL data from every public link we use and
 * stores it in the database exactly as the source sends it.
 *
 * No price adjustment, no invented candles, no changes to existing rows
 * beyond the source's own newer values (upsert on the primary key).
 *
 * Sources (all public, no key, no paid endpoint):
 *  1) ShareHub daily history
 *     GET https://sharehubnepal.com/data/api/v1/price-history?symbol=..&pageSize=10&page=N
 *     -> data/chart.db ohlcv_daily (source='sharehub-price-history')
 *     Pages are newest-first. Catch-up stops when a page reaches the newest
 *     date already stored for that symbol. Symbols with no stored bar get
 *     their full ShareHub history (bounded by --max-pages).
 *  2) ShareHub live minute data (current/last session only)
 *     GET /live/api/v1/daily-graph/company/{SYMBOL}
 *       -> [{time, contractRate, contractQuantity}] real trades
 *     GET /live/api/v1/daily-graph/index/candle/{INDEX}
 *       -> [{time, open, high, low, close, volume}] real 1-minute candles
 *     -> data/darisir.db intraday_candles (1-minute, real volume)
 *     Only real session minutes are stored (Mon-Fri 11:00-15:00 NPT).
 *     A closed day gives no new minutes; Friday's last session stays as-is.
 *  3) Corporate actions are NOT touched here. They are raw facts and stay
 *     in corporate_actions for later, separate use.
 *
 * Calendar rule (same as the app): Saturday always closed; Sunday closed
 * from 2026-04-06 (Mon-Fri regime). Older Sunday bars already in the DB
 * are left alone — this collector never deletes anything.
 *
 * Usage:
 *   node scripts/collect-raw-all.mjs --mode=daily [--limit=50] [--offset=0] [--max-pages=400]
 *   node scripts/collect-raw-all.mjs --mode=intraday [--limit=100]
 *   node scripts/collect-raw-all.mjs --mode=verify
 *   node scripts/collect-raw-all.mjs            (daily catch-up, then intraday)
 */
import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const CHART_DB = path.join(root, "data", "chart.db");
const DARISIR_DB = path.join(root, "data", "darisir.db");
if (!fs.existsSync(CHART_DB)) { console.error("missing", CHART_DB); process.exit(1); }
if (!fs.existsSync(DARISIR_DB)) { console.error("missing", DARISIR_DB); process.exit(1); }

const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const [k, v] = a.replace(/^--/, "").split("=");
  return [k, v ?? true];
}));
const MODE = String(args.mode ?? "all");
const LIMIT = args.limit ? Number(args.limit) : Infinity;
const OFFSET = args.offset ? Number(args.offset) : 0;
const MAX_PAGES = args["max-pages"] ? Number(args["max-pages"]) : 400;
const DELAY = Math.max(80, Number(args.delay ?? 200));
const UA = "ActionNepseBot/1.0 (+local research)";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const nowIso = () => new Date().toISOString();

// ── calendar helpers (mirrors src/lib/charting/calendar.ts + db.ts) ──
function nptParts(tsSec) {
  const d = new Date((tsSec + 20700) * 1000);
  return { dow: d.getUTCDay(), mins: d.getUTCHours() * 60 + d.getUTCMinutes(), iso: d.toISOString().slice(0, 10) };
}
function isTradingDate(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const dow = new Date(`${iso}T12:00:00+05:45`).getUTCDay();
  if (dow === 6) return false; // Saturday always closed
  if (dow === 0 && iso >= "2026-04-06") return false; // Sunday closed in Mon-Fri regime
  return true;
}
function isRealSessionMinute(tsSec) {
  const { dow, mins } = nptParts(tsSec);
  if (dow === 0 || dow === 6) return false;
  return mins >= 11 * 60 && mins < 15 * 60;
}

// ── HTTP ──
async function getJson(url, attempt = 1) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), 20000);
  try {
    const res = await fetch(url, { headers: { "user-agent": UA, accept: "application/json" }, signal: ac.signal });
    if (res.status === 429 || res.status >= 500) throw new Error(`HTTP ${res.status}`);
    if (!res.ok) return { status: res.status, body: null };
    return { status: res.status, body: await res.json().catch(() => null) };
  } catch (e) {
    if (attempt >= 3) throw e;
    await sleep(700 * attempt);
    return getJson(url, attempt + 1);
  } finally { clearTimeout(t); }
}
async function fetchAll(urls, fn, concurrency = 4) {
  const out = new Array(urls.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, urls.length) }, async () => {
    while (i < urls.length) { const k = i++; out[k] = await fn(urls[k]); }
  }));
  return out;
}

// ── DB handles ──
const chart = new Database(CHART_DB);
chart.pragma("journal_mode = WAL");
const darisir = new Database(DARISIR_DB);
darisir.pragma("journal_mode = WAL");

const stmtDaily = chart.prepare(`
  INSERT INTO ohlcv_daily (symbol, trade_date, open, high, low, close, prev_close, volume, turnover, trades, source, fetched_at, status)
  VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, 'sharehub-price-history', ?, 'ok')
  ON CONFLICT(symbol, trade_date) DO UPDATE SET
    open=excluded.open, high=excluded.high, low=excluded.low, close=excluded.close,
    volume=excluded.volume, turnover=excluded.turnover, trades=excluded.trades,
    source=excluded.source, fetched_at=excluded.fetched_at, status='ok'
`);
const stmtIntraday = darisir.prepare(`
  INSERT INTO intraday_candles(symbol, ts, open, high, low, close, volume)
  VALUES (?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(symbol, ts) DO UPDATE SET
    open=intraday_candles.open, high=max(intraday_candles.high, excluded.high),
    low=min(intraday_candles.low, excluded.low), close=excluded.close,
    volume=max(intraday_candles.volume, excluded.volume)
`);

function validDailyRow(r) {
  return r && r.tradeDate && isTradingDate(r.tradeDate) && r.close > 0 &&
    r.open > 0 && r.high >= r.low && r.high >= Math.max(r.open, r.close) && r.low <= Math.min(r.open, r.close);
}

// ── 1) daily catch-up from ShareHub ──
async function collectDaily() {
  const symbols = chart.prepare(
    "SELECT symbol FROM symbols WHERE listed IN (1, TRUE) ORDER BY symbol",
  ).all().map((r) => r.symbol).slice(OFFSET, OFFSET + LIMIT);
  const maxDate = chart.prepare("SELECT MAX(trade_date) AS m FROM ohlcv_daily WHERE symbol = ?");
  const stats = { symbols: 0, pages: 0, upserted: 0, rejected: 0, noHistory: 0, errors: 0 };
  console.log(`[daily] symbols=${symbols.length} maxPages=${MAX_PAGES} delay=${DELAY}ms`);
  for (const symbol of symbols) {
    stats.symbols++;
    const have = maxDate.get(symbol)?.m ?? null;
    let page = 1, done = false, gotAny = false;
    while (!done && page <= MAX_PAGES) {
      const url = `https://sharehubnepal.com/data/api/v1/price-history?symbol=${encodeURIComponent(symbol)}&pageSize=10&page=${page}`;
      const { status, body } = await getJson(url).catch(() => ({ status: 0, body: null }));
      if (status !== 200 || !body?.success) { stats.errors++; break; }
      const content = body.data?.content ?? [];
      const totalPages = body.data?.totalPages ?? 0;
      if (!content.length) break;
      gotAny = true;
      stats.pages++;
      const rows = [];
      let oldestOnPage = "9999-12-31";
      for (const c of content) {
        const row = {
          tradeDate: String(c.date ?? "").slice(0, 10),
          open: Number(c.open), high: Number(c.high), low: Number(c.low), close: Number(c.close),
          volume: c.volume == null ? null : Number(c.volume),
          turnover: c.turnover == null ? null : Number(c.turnover),
          trades: c.transactions == null ? null : Number(c.transactions),
        };
        if (row.tradeDate < oldestOnPage) oldestOnPage = row.tradeDate;
        if (validDailyRow(row)) rows.push(row); else stats.rejected++;
      }
      if (rows.length) {
        const tx = chart.transaction((list) => {
          const at = nowIso();
          for (const r of list) stmtDaily.run(symbol, r.tradeDate, r.open, r.high, r.low, r.close, r.volume, r.turnover, r.trades, at);
        });
        tx(rows);
        stats.upserted += rows.length;
      }
      // Stop when this page already reaches stored history, or server ends.
      if (have && oldestOnPage <= have) done = true;
      else if (page >= totalPages) done = true;
      page++;
      await sleep(DELAY);
    }
    if (!gotAny) stats.noHistory++;
    if (stats.symbols % 50 === 0) console.log(`[daily] ${stats.symbols}/${symbols.length} upserted=${stats.upserted} rejected=${stats.rejected} noHistory=${stats.noHistory} errors=${stats.errors}`);
  }
  console.log("[daily] DONE", JSON.stringify(stats));
  return stats;
}

// ── 2) live intraday from ShareHub ──
function aggregateMinutes(rows) {
  const byMin = new Map();
  for (const r of rows) {
    if (!isRealSessionMinute(r.ts) || r.close <= 0) continue;
    const key = Math.floor(r.ts / 60) * 60;
    const cur = byMin.get(key);
    if (!cur) byMin.set(key, { ts: key, open: r.open, high: r.high, low: r.low, close: r.close, volume: r.volume ?? 0 });
    else {
      cur.high = Math.max(cur.high, r.high); cur.low = Math.min(cur.low, r.low);
      cur.close = r.close; cur.volume += r.volume ?? 0;
    }
  }
  return [...byMin.values()].sort((a, b) => a.ts - b.ts);
}

const INDEX_NAMES = ["NEPSE", "BANKING", "DEVELOPMENTBANK", "HYDROPOWER", "FINANCE", "HOTEL", "LIFEINSURANCE", "MANUFACTURING", "MICROFINANCE", "NONLIFEINSURANCE", "OTHERS", "TRADING"];
const INDEX_SYMBOL_FOR = { NEPSE: "NEPSE INDEX", DEVELOPMENTBANK: "DEVELOPMENT BANK", LIFEINSURANCE: "LIFE INSURANCE", NONLIFEINSURANCE: "NON LIFE INSURANCE" };

async function collectIntraday() {
  const stats = { stocks: 0, stockCandles: 0, indexes: 0, indexCandles: 0, errors: 0, empty: 0 };
  // stocks first (real trade ticks → real 1m candles with real volume)
  const symbols = chart.prepare(
    "SELECT symbol FROM symbols WHERE listed IN (1, TRUE) AND kind IN ('stock','mutual_fund','debenture') ORDER BY symbol",
  ).all().map((r) => r.symbol).slice(OFFSET, OFFSET + LIMIT);
  console.log(`[intraday] stock symbols=${symbols.length}`);
  await fetchAll(symbols, async (symbol) => {
    stats.stocks++;
    const { status, body } = await getJson(`https://sharehubnepal.com/live/api/v1/daily-graph/company/${encodeURIComponent(symbol)}`).catch(() => ({ status: 0, body: null }));
    if (status !== 200 || !Array.isArray(body)) { stats.errors++; return; }
    if (!body.length) { stats.empty++; return; }
    const ticks = [];
    for (const r of body) {
      const ts = Number(r.time), price = Number(r.contractRate), qty = Number(r.contractQuantity);
      if (Number.isFinite(ts) && Number.isFinite(price) && price > 0) {
        ticks.push({ ts: Math.floor(ts), open: price, high: price, low: price, close: price, volume: Number.isFinite(qty) && qty > 0 ? qty : 0 });
      }
    }
    const bars = aggregateMinutes(ticks);
    if (bars.length) {
      const tx = darisir.transaction((list) => {
        for (const b of list) stmtIntraday.run(symbol, b.ts, b.open, b.high, b.low, b.close, b.volume);
      });
      tx(bars);
      stats.stockCandles += bars.length;
    }
    await sleep(DELAY);
  }, 4);
  console.log(`[intraday] stocks done`, JSON.stringify(stats));
  // indices (real 1m candles straight from the source)
  for (const name of INDEX_NAMES) {
    const symbol = INDEX_SYMBOL_FOR[name] ?? name;
    const { status, body } = await getJson(`https://sharehubnepal.com/live/api/v1/daily-graph/index/candle/${encodeURIComponent(name)}`).catch(() => ({ status: 0, body: null }));
    if (status !== 200 || !Array.isArray(body) || !body.length) { stats.errors++; continue; }
    const rows = body.map((r) => ({
      ts: Math.floor(Number(r.time)), open: Number(r.open), high: Number(r.high),
      low: Number(r.low), close: Number(r.close), volume: Number(r.volume) || 0,
    })).filter((r) => Number.isFinite(r.ts) && r.close > 0);
    const bars = aggregateMinutes(rows);
    if (bars.length) {
      const tx = darisir.transaction((list) => {
        for (const b of list) stmtIntraday.run(symbol, b.ts, b.open, b.high, b.low, b.close, b.volume);
      });
      tx(bars);
      stats.indexes++; stats.indexCandles += bars.length;
    }
    await sleep(DELAY);
  }
  console.log("[intraday] DONE", JSON.stringify(stats));
  return stats;
}

// ── 3) verify structure ──
function verify() {
  const q = (db, sql) => db.prepare(sql).get();
  const out = {
    daily: q(chart, "SELECT COUNT(*) n, COUNT(DISTINCT symbol) s, MIN(trade_date) mn, MAX(trade_date) mx FROM ohlcv_daily"),
    dailyBadOhlc: q(chart, "SELECT COUNT(*) n FROM ohlcv_daily WHERE close<=0 OR high<low OR high<open OR high<close OR low>open OR low>close"),
    intraday: q(darisir, "SELECT COUNT(*) n, COUNT(DISTINCT symbol) s, MIN(ts) mn, MAX(ts) mx, SUM(volume) vol FROM intraday_candles"),
    intradayVol0: q(darisir, "SELECT COUNT(*) n FROM intraday_candles WHERE volume<=0"),
    symbolsListed: q(chart, "SELECT COUNT(*) n FROM symbols WHERE listed IN (1, TRUE)"),
    symbolsWithDaily: q(chart, "SELECT COUNT(DISTINCT symbol) n FROM ohlcv_daily"),
    symbolsWithIntraday: q(darisir, "SELECT COUNT(DISTINCT symbol) n FROM intraday_candles"),
    corporateActions: q(chart, "SELECT COUNT(*) n, COUNT(DISTINCT symbol) s FROM corporate_actions"),
  };
  console.log("[verify]", JSON.stringify(out, null, 1));
  return out;
}

try {
  if (MODE === "daily") await collectDaily();
  else if (MODE === "intraday") await collectIntraday();
  else if (MODE === "verify") verify();
  else { await collectDaily(); await collectIntraday(); }
  if (MODE !== "verify") verify();
} finally {
  chart.close(); darisir.close();
}
