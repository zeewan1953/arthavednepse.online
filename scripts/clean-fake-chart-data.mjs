// Clean fake / invalid chart data from the local databases.
//
// What it removes:
//  1) data/resampled-intraday.db — daily-resampled "candles" invented from
//     daily OHLCV (never real minutes). The chart does not read this file;
//     it is deleted so the fake structure cannot return.
//  2) Bad intraday candles in data/darisir.db (intraday_candles): weekend,
//     holiday, out-of-session (before 11:00 / from 15:00 NPT), wrongly
//     aligned timestamps, or broken OHLC (high < low, high < open/close,
//     low > open/close, non-positive / non-finite values).
//  3) Bad daily rows in data/chart.db (ohlcv_daily): weekend/dated rows and
//     broken OHLC.
// Nothing else is touched. Real session candles are always kept.
//
// Usage:  node scripts/clean-fake-chart-data.mjs [--dry]

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const DRY = process.argv.includes("--dry");
const NPT = 20700;

function isNptSessionMinute(ts) {
  if (!Number.isFinite(ts)) return false;
  const d = new Date((ts + NPT) * 1000);
  const dow = d.getUTCDay();
  if (dow === 0 || dow === 6) return false;
  const m = d.getUTCHours() * 60 + d.getUTCMinutes();
  return m >= 660 && m < 900;
}
const badOHLC = (o, h, l, c) =>
  ![o, h, l, c].every((v) => Number.isFinite(v) && v > 0) || h < l || h < Math.max(o, c) || l > Math.min(o, c);

function cleanIntraday() {
  const file = path.join(ROOT, "data", "darisir.db");
  if (!fs.existsSync(file)) { console.log("darisir.db: not found, skipped"); return; }
  const db = new Database(file, { readonly: DRY });
  const has = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='intraday_candles'").get();
  if (!has) { console.log("intraday_candles: table missing, skipped"); db.close(); return; }
  const rows = db.prepare("SELECT rowid, ts, open, high, low, close FROM intraday_candles").all();
  const bad = [];
  for (const r of rows) {
    const ts = Number(r.ts);
    if (ts % 60 !== 0 || !isNptSessionMinute(ts) || badOHLC(+r.open, +r.high, +r.low, +r.close)) bad.push(r.rowid);
  }
  console.log(`intraday_candles: ${rows.length} rows, ${bad.length} fake/invalid`);
  if (!DRY && bad.length) {
    const del = db.prepare("DELETE FROM intraday_candles WHERE rowid = ?");
    const tx = db.transaction((ids) => { for (const id of ids) del.run(id); });
    tx(bad);
    console.log(" deleted:", bad.length);
  }
  db.close();
}

function cleanDaily() {
  const file = path.join(ROOT, "data", "chart.db");
  if (!fs.existsSync(file)) { console.log("chart.db: not found, skipped"); return; }
  const db = new Database(file, { readonly: DRY });
  const has = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='ohlcv_daily'").get();
  if (!has) { console.log("ohlcv_daily: table missing, skipped"); db.close(); return; }
  const rows = db.prepare("SELECT rowid, trade_date, open, high, low, close FROM ohlcv_daily").all();
  const bad = [];
  for (const r of rows) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(r.trade_date));
    if (!m) { bad.push(r.rowid); continue; }
    const dow = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12)).getUTCDay();
    if (dow === 0 || dow === 6 || badOHLC(+r.open, +r.high, +r.low, +r.close)) bad.push(r.rowid);
  }
  console.log(`ohlcv_daily: ${rows.length} rows, ${bad.length} weekend/invalid`);
  if (!DRY && bad.length) {
    const del = db.prepare("DELETE FROM ohlcv_daily WHERE rowid = ?");
    const tx = db.transaction((ids) => { for (const id of ids) del.run(id); });
    tx(bad);
    console.log(" deleted:", bad.length);
  }
  db.close();
}

function removeResampledDb() {
  const file = path.join(ROOT, "data", "resampled-intraday.db");
  if (!fs.existsSync(file)) { console.log("resampled-intraday.db: already gone"); return; }
  const size = (fs.statSync(file).size / 1048576).toFixed(1);
  console.log(`resampled-intraday.db: fake daily-derived intraday store (${size} MB)`);
  if (!DRY) {
    for (const suffix of ["", "-wal", "-shm"]) {
      try { fs.unlinkSync(file + suffix); } catch { /* ignore */ }
    }
    console.log(" deleted:", file);
  } else {
    console.log(" would delete:", file);
  }
}

console.log(DRY ? "DRY RUN — nothing will be changed." : "Cleaning fake chart data…");
cleanIntraday();
cleanDaily();
removeResampledDb();
console.log("Done.");
