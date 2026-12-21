#!/usr/bin/env node
/**
 * Raw collector for the ShareHub links the user gave. Stores data exactly
 * as the source sends it. No price change, no invented rows.
 *
 * Links:
 *  1) GET /live/api/v1/nepselive/market-status?queryKey=marketStatus
 *       -> {isOpen, asOf, id}          -> market_status_raw (darisir.db)
 *  2) GET /live/api/v2/nepselive/home-page-data
 *       -> marketStatus, marketSummary, stockSummary, indices, subIndices,
 *          topGainers/Losers/Transactions/... (whole payload kept raw)
 *       -> home_page_raw (full JSON) + home_index_raw (per index row)
 *  3) GET /data/api/v1/featured-item?Page=1&Size=100
 *       -> advert/banner items only (no market data; verified: 30 items,
 *          type PopupBanner/Html). Still stored raw in featured_item_raw
 *          so nothing the user linked is lost.
 *  4) GET /live/api/v1/daily-graph/index/candle/{INDEX}
 *       -> [{time, open, high, low, close, volume}] real 1m candles
 *       -> intraday_candles (darisir.db), real session minutes only.
 *
 * Run once:  node scripts/collect-raw-links.mjs
 * Run loop:  node scripts/collect-raw-links.mjs --loop=60   (every 60s)
 */
import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const CHART_DB = path.join(root, "data", "chart.db");
const DARISIR_DB = path.join(root, "data", "darisir.db");
const BASE = "https://sharehubnepal.com";
const UA = "ActionNepseBot/1.0 (+local research)";
const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const [k, v] = a.replace(/^--/, "").split("=");
  return [k, v ?? true];
}));
const LOOP_SEC = args.loop ? Number(args.loop) : 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const nowIso = () => new Date().toISOString();

function isRealSessionMinute(tsSec) {
  const d = new Date((tsSec + 20700) * 1000);
  const dow = d.getUTCDay();
  if (dow === 0 || dow === 6) return false;
  const mins = d.getUTCHours() * 60 + d.getUTCMinutes();
  return mins >= 11 * 60 && mins < 15 * 60;
}

async function getJson(url, attempt = 1) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), 25000);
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

const darisir = new Database(DARISIR_DB);
darisir.pragma("journal_mode = WAL");
darisir.exec(`
CREATE TABLE IF NOT EXISTS market_status_raw (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  fetched_at TEXT NOT NULL, is_open TEXT, as_of TEXT, source_id INTEGER,
  raw_json TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS home_page_raw (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  fetched_at TEXT NOT NULL, market_status TEXT, market_time TEXT,
  raw_json TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS home_index_raw (
  fetched_at TEXT NOT NULL, kind TEXT NOT NULL, name TEXT, symbol TEXT,
  current_value REAL, change REAL, change_percent REAL, sector TEXT,
  raw_json TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS featured_item_raw (
  id INTEGER PRIMARY KEY, fetched_at TEXT NOT NULL, name TEXT, title TEXT,
  type TEXT, slot_id TEXT, is_active INTEGER, is_promoted INTEGER,
  platform TEXT, order_no INTEGER, image_url TEXT, action_name TEXT,
  action_url TEXT, raw_json TEXT NOT NULL
);
`);
const stmtStatus = darisir.prepare("INSERT INTO market_status_raw (fetched_at,is_open,as_of,source_id,raw_json) VALUES (?,?,?,?,?)");
const stmtHome = darisir.prepare("INSERT INTO home_page_raw (fetched_at,market_status,market_time,raw_json) VALUES (?,?,?,?)");
const stmtHomeIdx = darisir.prepare("INSERT INTO home_index_raw (fetched_at,kind,name,symbol,current_value,change,change_percent,sector,raw_json) VALUES (?,?,?,?,?,?,?,?,?)");
const stmtFeat = darisir.prepare(`
  INSERT INTO featured_item_raw (id,fetched_at,name,title,type,slot_id,is_active,is_promoted,platform,order_no,image_url,action_name,action_url,raw_json)
  VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)
  ON CONFLICT(id) DO UPDATE SET fetched_at=excluded.fetched_at, name=excluded.name, title=excluded.title,
    type=excluded.type, slot_id=excluded.slot_id, is_active=excluded.is_active, is_promoted=excluded.is_promoted,
    platform=excluded.platform, order_no=excluded.order_no, image_url=excluded.image_url,
    action_name=excluded.action_name, action_url=excluded.action_url, raw_json=excluded.raw_json
`);
const stmtIntra = darisir.prepare(`
  INSERT INTO intraday_candles(symbol, ts, open, high, low, close, volume)
  VALUES (?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(symbol, ts) DO UPDATE SET
    open=intraday_candles.open, high=max(intraday_candles.high, excluded.high),
    low=min(intraday_candles.low, excluded.low), close=excluded.close,
    volume=max(intraday_candles.volume, excluded.volume)
`);

function intradayTx(symbol, rows) {
  const clean = rows.filter((r) => Number.isFinite(r.ts) && r.close > 0 && isRealSessionMinute(r.ts));
  if (!clean.length) return 0;
  darisir.transaction((list) => {
    for (const r of list) stmtIntra.run(symbol, Math.floor(r.ts), r.open, r.high, r.low, r.close, r.volume ?? 0);
  })(clean);
  return clean.length;
}

const INDEXES = [
  ["NEPSE", "NEPSE INDEX"], ["BANKING", "BANKING"], ["DEVELOPMENTBANK", "DEVELOPMENT BANK"],
  ["HYDROPOWER", "HYDROPOWER"], ["FINANCE", "FINANCE"], ["HOTEL", "HOTEL"],
  ["LIFEINSURANCE", "LIFE INSURANCE"], ["MANUFACTURING", "MANUFACTURING"],
  ["MICROFINANCE", "MICROFINANCE"], ["NONLIFEINSURANCE", "NON LIFE INSURANCE"],
  ["OTHERS", "OTHERS"], ["TRADING", "TRADING"],
];

async function runOnce() {
  const at = nowIso();
  const result = { at, status: null, homeKeys: 0, homeIndexes: 0, featured: 0, indexCandles: 0, errors: [] };

  // 1) market status
  const s = await getJson(`${BASE}/live/api/v1/nepselive/market-status?queryKey=marketStatus`).catch(() => null);
  if (s?.body) {
    stmtStatus.run(at, String(s.body.isOpen ?? ""), String(s.body.asOf ?? ""), s.body.id ?? null, JSON.stringify(s.body));
    result.status = s.body.isOpen ?? null;
  } else result.errors.push("market-status");

  // 2) home page
  const h = await getJson(`${BASE}/live/api/v2/nepselive/home-page-data`).catch(() => null);
  if (h?.body && typeof h.body === "object") {
    const b = h.body;
    stmtHome.run(at, String(b.marketStatus?.status ?? ""), String(b.marketStatus?.time ?? ""), JSON.stringify(b));
    result.homeKeys = Object.keys(b).length;
    const tx = darisir.transaction(() => {
      for (const [kind, list] of [["index", b.indices], ["sub_index", b.subIndices]]) {
        if (!Array.isArray(list)) continue;
        for (const r of list) {
          stmtHomeIdx.run(at, kind, r.name ?? null, r.symbol ?? null,
            r.currentValue ?? null, r.change ?? null, r.changePercent ?? null, r.sector ?? null, JSON.stringify(r));
          result.homeIndexes++;
        }
      }
    });
    tx();
  } else result.errors.push("home-page-data");

  // 3) featured items (advert data, still stored raw)
  const f = await getJson(`${BASE}/data/api/v1/featured-item?Page=1&Size=100`).catch(() => null);
  const items = f?.body?.data?.content ?? [];
  if (Array.isArray(items) && items.length) {
    darisir.transaction(() => {
      for (const r of items) {
        stmtFeat.run(r.id, at, r.name ?? null, r.title ?? null, r.type ?? null, r.slotId ?? null,
          r.isActive ? 1 : 0, r.isPromoted ? 1 : 0, r.platform ?? null, r.order ?? null,
          r.imageUrl ?? null, r.actionName ?? null, r.actionUrl ?? null, JSON.stringify(r));
        result.featured++;
      }
    })();
  } else result.errors.push("featured-item");

  // 4) index 1m candles -> intraday_candles
  for (const [apiName, symbol] of INDEXES) {
    const c = await getJson(`${BASE}/live/api/v1/daily-graph/index/candle/${encodeURIComponent(apiName)}`).catch(() => null);
    if (Array.isArray(c?.body)) {
      result.indexCandles += intradayTx(symbol, c.body.map((r) => ({
        ts: Number(r.time), open: Number(r.open), high: Number(r.high),
        low: Number(r.low), close: Number(r.close), volume: Number(r.volume) || 0,
      })));
    } else result.errors.push(`index-candle:${apiName}`);
    await sleep(150);
  }

  console.log(JSON.stringify(result));
  return result;
}

try {
  if (LOOP_SEC > 0) {
    for (;;) { await runOnce(); await sleep(LOOP_SEC * 1000); }
  } else {
    await runOnce();
    const q = (sql) => darisir.prepare(sql).get();
    console.log("[verify-links]", JSON.stringify({
      marketStatus: q("SELECT COUNT(*) n, MAX(fetched_at) last FROM market_status_raw"),
      homePage: q("SELECT COUNT(*) n, MAX(fetched_at) last FROM home_page_raw"),
      homeIndex: q("SELECT COUNT(*) n, COUNT(DISTINCT symbol) s, MAX(fetched_at) last FROM home_index_raw"),
      featured: q("SELECT COUNT(*) n, MAX(fetched_at) last FROM featured_item_raw"),
      intraday: q("SELECT COUNT(*) n, COUNT(DISTINCT symbol) s, MIN(ts) mn, MAX(ts) mx FROM intraday_candles"),
    }));
  }
} finally {
  setTimeout(() => { try { darisir.close(); } catch {} }, 50);
}
