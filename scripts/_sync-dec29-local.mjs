import fs from "node:fs";
import Database from "better-sqlite3";

const db = new Database("data/chart.db");
db.pragma("journal_mode = WAL");

const INDEX_MAP = [
  ["NEPSE INDEX", "NEPSE"],
  ["BANKING SUBINDEX", "BANKING"],
  ["DEVELOPMENT BANK INDEX", "DEVBANK"],
  ["FINANCE INDEX", "FINANCE"],
  ["FLOAT INDEX", "FLOAT"],
  ["HOTELS AND TOURISM INDEX", "HOTELS"],
  ["HYDROPOWER INDEX", "HYDROPOWER"],
  ["INVESTMENT INDEX", "INVESTMENT"],
  ["LIFE INSURANCE", "LIFEINSU"],
  ["MANUFACTURING AND PROCESSING", "MANUFACTURE"],
  ["MICROFINANCE INDEX", "MICROFINANCE"],
  ["MUTUAL FUND", "MUTUAL"],
  ["NON LIFE INSURANCE", "NONLIFEINSU"],
  ["OTHERS INDEX", "OTHERS"],
  ["SENSITIVE FLOAT INDEX", "SENFLOAT"],
  ["SENSITIVE INDEX", "SENSITIVE"],
  ["TRADING INDEX", "TRADING"],
];

async function fetchSh(sym, size = 25) {
  const url = `https://sharehubnepal.com/data/api/v1/price-history?symbol=${encodeURIComponent(sym)}&page=1&size=${size}`;
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(15000) });
      if (!r.ok) return [];
      const j = await r.json();
      return Array.isArray(j?.data?.content) ? j.data.content : [];
    } catch {
      await new Promise((res) => setTimeout(res, 600 * (i + 1)));
    }
  }
  return [];
}

function validBar(o, h, l, c) {
  return [o, h, l, c].every((n) => typeof n === "number" && Number.isFinite(n) && n > 0) && h >= Math.max(o, c) && l <= Math.min(o, c) && h >= l;
}

const nowIso = new Date().toISOString();
const audit = [];
let inserted = 0, updated = 0, skipped = 0;

const selectStmt = db.prepare("SELECT open, high, low, close, volume, turnover, trades, source, status FROM ohlcv_daily WHERE symbol=? AND trade_date=?");
const insertStmt = db.prepare(`
  INSERT INTO ohlcv_daily (symbol, trade_date, open, high, low, close, prev_close, volume, turnover, trades, source, fetched_at, status)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ok')
`);
const updateStmt = db.prepare(`
  UPDATE ohlcv_daily
  SET open=?, high=?, low=?, close=?, volume=?, turnover=?, trades=?, source=?, fetched_at=?, status='ok'
  WHERE symbol=? AND trade_date=? AND (source IS NULL OR source <> 'nepse-verified')
`);

function applyBar(symbol, date, o, h, l, c, vol, turnover, trades, source, forceOverwrite = false) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < "2026-12-01" || date > "2026-12-29") return;
  if (!validBar(o, h, l, c)) { skipped++; return; }
  const cur = selectStmt.get(symbol, date);
  if (!cur) {
    insertStmt.run(symbol, date, o, h, l, c, null, vol, turnover, trades, source, nowIso);
    inserted++;
    audit.push({ action: "insert", symbol, date, before: null, after: { o, h, l, c, v: vol, source } });
    return;
  }
  if (cur.source === "nepse-verified") { skipped++; return; }
  const same = cur.open === o && cur.high === h && cur.low === l && cur.close === c && cur.volume === vol && cur.source === source && cur.status === "ok";
  if (same) { skipped++; return; }
  // Only upgrade non-sharehub/partial rows or mismatched index rows
  if (forceOverwrite || (cur.source && !cur.source.startsWith("sharehub"))) {
    updateStmt.run(o, h, l, c, vol, turnover, trades, source, nowIso, symbol, date);
    updated++;
    audit.push({ action: "update", symbol, date, before: cur, after: { o, h, l, c, v: vol, source } });
  } else {
    skipped++;
  }
}

(async () => {
  console.log("=== 1. Syncing 17 indices (Dec 1 - Dec 29, 2026) from ShareHub ===");
  for (const [dbSym, shSym] of INDEX_MAP) {
    const rows = await fetchSh(shSym, 25);
    let n = 0;
    for (const r of rows) {
      const date = String(r.date || "").slice(0, 10);
      if (date < "2026-12-01" || date > "2026-12-29") continue;
      const o = Number(r.open), h = Number(r.high), l = Number(r.low), c = Number(r.close);
      const to = r.turnover != null && Number.isFinite(Number(r.turnover)) ? Number(r.turnover) : null;
      const tr = r.transactions != null && Number.isFinite(Number(r.transactions)) ? Number(r.transactions) : null;
      // Convention in chart.db for indices: volume stores turnover (matching existing NEPSE INDEX & subindices)
      const vol = to != null && to > 0 ? to : (r.volume != null ? Number(r.volume) : null);
      applyBar(dbSym, date, o, h, l, c, vol, to, tr, "sharehub index history", true);
      n++;
    }
    console.log(`  ${dbSym.padEnd(30)} (${shSym}): checked ${n} rows`);
  }

  console.log("\n=== 2. Upgrading partial non-ShareHub Dec 28/29 stock rows + checking missing Dec 29 ===");
  const partialSyms = new Set();
  for (const r of db.prepare("SELECT DISTINCT symbol FROM ohlcv_daily WHERE trade_date IN ('2026-12-28','2026-12-29') AND source NOT LIKE 'sharehub%' AND source <> 'nepse-verified'").all()) {
    partialSyms.add(r.symbol);
  }
  for (const r of db.prepare(`
    SELECT d28.symbol FROM ohlcv_daily d28
    LEFT JOIN ohlcv_daily d29 ON d28.symbol = d29.symbol AND d29.trade_date = '2026-12-29'
    WHERE d28.trade_date = '2026-12-28' AND d29.symbol IS NULL
  `).all()) {
    partialSyms.add(r.symbol);
  }
  partialSyms.add("BNL");
  console.log(`  Checking ${partialSyms.size} stock symbols on ShareHub...`);
  let done = 0;
  for (const sym of [...partialSyms].sort()) {
    const rows = await fetchSh(sym, 5);
    for (const r of rows) {
      const date = String(r.date || "").slice(0, 10);
      if (date !== "2026-12-28" && date !== "2026-12-29") continue;
      const o = Number(r.open), h = Number(r.high), l = Number(r.low), c = Number(r.close);
      const vol = r.volume != null ? Number(r.volume) : null;
      const to = r.turnover != null ? Number(r.turnover) : null;
      const tr = r.transactions != null ? Number(r.transactions) : null;
      applyBar(sym, date, o, h, l, c, vol, to, tr, "sharehub stock history", false);
    }
    done++;
    if (done % 25 === 0) console.log(`  ... ${done}/${partialSyms.size}`);
  }

  fs.writeFileSync("scripts/_audit-dec29-sync.json", JSON.stringify({ at: nowIso, inserted, updated, skipped, changes: audit }, null, 2));
  console.log(`\nDONE: inserted=${inserted}, updated=${updated}, skipped=${skipped}, auditRows=${audit.length}`);
  db.close();
})();
