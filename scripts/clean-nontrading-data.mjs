/**
 * Remove non-trading-day rows from every stock table.
 *
 * Daily rows: Sat/Sun (NPT) are removed. Mon-Fri public holidays stay,
 * because a Mon-Fri holiday depends on the real holiday list and a
 * missing row may also mean the stock did not trade that day.
 * Intraday rows: only Mon-Fri 11:00-15:00 NPT are kept.
 *
 * Run: node scripts/clean-nontrading-data.mjs [--dry]
 * A backup copy is written to /tmp before any delete.
 */
import Database from "better-sqlite3";
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dry = process.argv.includes("--dry");
const NPT = 20700;

function isWeekendDaily(tradeDate) {
  const d = new Date(`${tradeDate}T12:00:00+05:45`);
  const dow = d.getUTCDay();
  return dow === 0 || dow === 6;
}
function isRealIntraday(ts) {
  const d = new Date((ts + NPT) * 1000);
  const dow = d.getUTCDay();
  if (dow === 0 || dow === 6) return false;
  const mins = d.getUTCHours() * 60 + d.getUTCMinutes();
  return mins >= 660 && mins < 900;
}

function cleanDb(path) {
  if (!existsSync(path)) { console.log(path, "missing"); return; }
  const db = new Database(path);
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name);
  const report = { db: path, backup: null };
  if (!dry) {
    const dir = join(tmpdir(), "nepse-clean-backup");
    mkdirSync(dir, { recursive: true });
    const bak = join(dir, `${path.split(/[\\/]/).pop()}.bak-clean-${Date.now()}.db`);
    copyFileSync(path, bak);
    report.backup = bak;
  }
  const del = db.transaction((fn) => fn());

  if (tables.includes("ohlcv_daily")) {
    const rows = db.prepare("SELECT rowid, trade_date FROM ohlcv_daily").all();
    const bad = rows.filter((r) => isWeekendDaily(r.trade_date)).map((r) => r.rowid);
    report.ohlcv_daily_rows = rows.length;
    report.ohlcv_daily_weekend_deleted = dry ? bad.length : bad.length;
    if (!dry && bad.length) {
      const stmt = db.prepare("DELETE FROM ohlcv_daily WHERE rowid = ?");
      const run = db.transaction(() => { for (const id of bad) stmt.run(id); });
      run();
    }
  }
  if (tables.includes("intraday_candles")) {
    const rows = db.prepare("SELECT symbol, ts FROM intraday_candles").all();
    const bad = rows.filter((r) => !isRealIntraday(r.ts));
    report.intraday_rows = rows.length;
    report.intraday_bad_deleted = bad.length;
    if (!dry && bad.length) {
      const stmt = db.prepare("DELETE FROM intraday_candles WHERE symbol = ? AND ts = ?");
      const run = db.transaction(() => { for (const r of bad) stmt.run(r.symbol, r.ts); });
      run();
    }
  }
  const left = {};
  for (const t of ["ohlcv_daily", "intraday_candles"]) {
    if (tables.includes(t)) left[t] = db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n;
  }
  report.remaining = left;
  db.close();
  console.log(JSON.stringify(report, null, 2));
}

cleanDb("data/chart.db");
cleanDb("data/darisir.db");
