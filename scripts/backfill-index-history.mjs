// Backfill long daily history for every NEPSE index and sub-index into
// data/chart.db (ohlcv_daily), from the public dataset
// menaceXnadin/nepse-historical-market-data-csv (unadjusted files).
//
// Rules (same as the rest of the app):
// - Real public data only. This is a public GitHub repository, not a paywall
//   and not a login wall.
// - Rows already in the DB win for their date (they come from the verified
//   collector); the download only fills missing days.
// - Hard OHLC checks: every value must be a finite number > 0, high >= max(open,
//   close) and low <= min(open, close) within a small tolerance. Bad rows are
//   skipped and counted, never written.
// - The download is verified against dates we already trust before writing:
//   every overlapping date where our DB has a close must match the download
//   within 0.5%. If a symbol fails verification, nothing is written for it.

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const Database = require("better-sqlite3");

const ROOT = process.cwd();
const DB_PATH = path.join(ROOT, "data", "chart.db");
const BASE = "https://raw.githubusercontent.com/menaceXnadin/nepse-historical-market-data-csv/master";

// symbol in chart.db -> dataset file stem
const MAP = {
  "NEPSE INDEX": "data/index/unadjusted/NEPSE_unadjusted.csv",
  "FLOAT INDEX": "data/index/unadjusted/FLOAT_unadjusted.csv",
  "SENSITIVE INDEX": "data/index/unadjusted/SENSITIVE_unadjusted.csv",
  "SENSITIVE FLOAT INDEX": "data/index/unadjusted/SENFLOAT_unadjusted.csv",
  "BANKING SUBINDEX": "data/subindices/unadjusted/BANKING_unadjusted.csv",
  "DEVELOPMENT BANK INDEX": "data/subindices/unadjusted/DEVBANK_unadjusted.csv",
  "FINANCE INDEX": "data/subindices/unadjusted/FINANCE_unadjusted.csv",
  "HOTELS AND TOURISM INDEX": "data/subindices/unadjusted/HOTELS_unadjusted.csv",
  "HYDROPOWER INDEX": "data/subindices/unadjusted/HYDROPOWER_unadjusted.csv",
  "INVESTMENT INDEX": "data/subindices/unadjusted/INVESTMENT_unadjusted.csv",
  "LIFE INSURANCE": "data/subindices/unadjusted/LIFEINSU_unadjusted.csv",
  "MANUFACTURING AND PROCESSING": "data/subindices/unadjusted/MANUFACTURE_unadjusted.csv",
  "MICROFINANCE INDEX": "data/subindices/unadjusted/MICROFINANCE_unadjusted.csv",
  "MUTUAL FUND": "data/subindices/unadjusted/MUTUAL_unadjusted.csv",
  "NON LIFE INSURANCE": "data/subindices/unadjusted/NONLIFEINSU_unadjusted.csv",
  "OTHERS INDEX": "data/subindices/unadjusted/OTHERS_unadjusted.csv",
  "TRADING INDEX": "data/subindices/unadjusted/TRADING_unadjusted.csv",
};

const only = process.argv[2] ? process.argv[2].toUpperCase() : null;

function parseCsv(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const header = lines[0].split(",").map((h) => h.trim().toLowerCase());
  const idx = Object.fromEntries(header.map((h, i) => [h, i]));
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const c = lines[i].split(",");
    const date = (c[idx.time] ?? "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    rows.push({
      date,
      open: Number(c[idx.open]),
      close: Number(c[idx.close]),
      high: Number(c[idx.high]),
      low: Number(c[idx.low]),
      volume: Number(c[idx.volume] ?? 0),
    });
  }
  return rows;
}

function valid(row) {
  for (const k of ["open", "close", "high", "low"]) {
    if (!Number.isFinite(row[k]) || row[k] <= 0) return false;
  }
  const tol = Math.max(0.02, row.close * 0.001);
  if (row.high + tol < Math.max(row.open, row.close)) return false;
  if (row.low - tol > Math.min(row.open, row.close)) return false;
  return true;
}

async function main() {
  const db = new Database(DB_PATH);
  db.pragma("journal_mode = WAL");
  const getCloses = db.prepare(
    "SELECT trade_date, close FROM ohlcv_daily WHERE symbol = ? AND close IS NOT NULL",
  );
  const exists = db.prepare(
    "SELECT 1 FROM ohlcv_daily WHERE symbol = ? AND trade_date = ? LIMIT 1",
  );
  const insert = db.prepare(
    `INSERT INTO ohlcv_daily (symbol, trade_date, open, high, low, close, prev_close, volume, turnover, trades, source, fetched_at, status)
     VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, ?, NULL, ?, ?, 'ok')
     ON CONFLICT(symbol, trade_date) DO NOTHING`,
  );
  const insertMany = db.transaction((rows, symbol, source, now) => {
    let n = 0;
    for (const r of rows) {
      const vol = Number.isFinite(r.volume) && r.volume > 0 ? Math.round(r.volume) : null;
      const res = insert.run(symbol, r.date, r.open, r.high, r.low, r.close, vol, source, now);
      n += res.changes;
    }
    return n;
  });

  const summary = [];
  for (const [symbol, rel] of Object.entries(MAP)) {
    if (only && symbol !== only) continue;
    try {
      const res = await fetch(`${BASE}/${rel}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const rows = parseCsv(await res.text());

      const bad = rows.filter((r) => !valid(r)).length;
      const good = rows.filter(valid);

      // Verify overlap against closes we already trust.
      const trusted = new Map(getCloses.all(symbol).map((r) => [r.trade_date, Number(r.close)]));
      let checked = 0;
      let mismatches = 0;
      let worst = 0;
      for (const r of good) {
        const t = trusted.get(r.date);
        if (t == null) continue;
        checked++;
        const diff = Math.abs(r.close - t) / t;
        worst = Math.max(worst, diff);
        if (diff > 0.005) mismatches++;
      }

      if (checked > 0 && mismatches > 0) {
        summary.push({ symbol, action: "SKIPPED (verification failed)", rows: good.length, checked, mismatches });
        continue;
      }

      const now = new Date().toISOString();
      const fresh = good.filter((r) => !exists.get(symbol, r.date));
      const inserted = fresh.length ? insertMany(fresh, symbol, "github-index-history", now) : 0;
      const span = good.length ? `${good[0].date} -> ${good[good.length - 1].date}` : "empty";
      summary.push({
        symbol,
        action: "ok",
        rows: good.length,
        bad,
        span,
        checked,
        mismatches,
        worstPct: +(worst * 100).toFixed(4),
        inserted,
      });
    } catch (e) {
      summary.push({ symbol, action: `ERROR ${e.message}` });
    }
  }

  for (const s of summary) console.log(JSON.stringify(s));
  const total = await Promise.resolve(
    db.prepare("SELECT COUNT(*) AS n FROM ohlcv_daily WHERE symbol IN (SELECT symbol FROM symbols WHERE kind IN ('index','sector_index'))").get().n,
  );
  console.log(`TOTAL index bars in chart.db: ${total}`);
  db.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
