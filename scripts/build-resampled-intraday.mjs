// DEPRECATED (2026-12-13): daily-resampled bars were FAKE intraday candles
// invented from daily OHLC. The chart no longer reads this store -- 15m/30m/60m
// are built only from real 1-minute candles (see intraday-calendar.ts), so an
// old period with no real data shows no_data instead of invented candles.
// Kept only for historical reference; do not run it to populate chart frames.
// Build data/resampled-intraday.db from the cleaned daily store (data/chart.db,
// ohlcv_daily) by resampling each trading day into 15m/30m/1h session buckets.
//
// HONESTY RULE: these resampled bars are NOT tick data. They are derived by
// spreading the day's real OHLC+V across its real session buckets, so they
// exist to keep the 15m/30m/1h frames populated and gap-free for dates that
// have no real minute candles. Every row is flagged source='daily_resampled'
// and is used ONLY where a day has no real 1-minute candles, so real ticks
// always win. Fake ticks are never created.
//
// Session: NEPSE Mon-Fri 11:00-15:00 NPT (UTC+5:45). Bucket keys anchor to the
// session open (11:00 NPT), exactly like standard charts, so 15m/30m/1h bars
// nest cleanly inside the day and never cross the lunch/close boundary.
//
// Usage: node scripts/build-resampled-intraday.mjs [--dry] [--symbol NABIL]
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";

const require = createRequire(import.meta.url);
const Database = require("better-sqlite3");

const DRY = process.argv.includes("--dry");
const symArg = (() => { const i = process.argv.indexOf("--symbol"); return i >= 0 ? process.argv[i + 1]?.toUpperCase() : null; })();

const ROOT = process.cwd();
const SRC = path.join(ROOT, "data", "chart.db");
const DST = path.join(ROOT, "data", "resampled-intraday.db");

const NPT_OFF = 20700; // 5*3600 + 45*60
const OPEN_MIN = 11 * 60; // 11:00 NPT
const CLOSE_MIN = 15 * 60; // 15:00 NPT
const INTERVALS = [15, 30, 60];

function isTradingDay(dateStr) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  const dow = d.getUTCDay();
  return dow !== 0 && dow !== 6;
}
function dayStartUtcSec(dateStr) {
  return Math.floor(Date.parse(`${dateStr}T00:00:00Z`) / 1000);
}
// epoch seconds (UTC) of NPT wall time HH:MM on trade date YYYY-MM-DD
function nptWallToEpoch(dateStr, mins) {
  const [Y, M, D] = dateStr.split("-").map(Number);
  return Math.floor(Date.UTC(Y, M - 1, D, 0, mins, 0) / 1000) - Math.floor(NPT_OFF);
                   // NOTE placeholder replaced below
}

function nptEpoch(dateStr, mins) {
  const [Y, M, D] = dateStr.split("-").map(Number);
  return Math.floor(Date.UTC(Y, M - 1, D) / 1000) + mins * 60 - NPT_OFF;
}

function backupIfExists(file) {
  if (!fs.existsSync(file)) return null;
  const dir = path.join(tmpdir(), "nepse-resample-backup");
  fs.mkdirSync(dir, { recursive: true });
  const bak = path.join(dir, `${path.basename(file)}.bak-${Date.now()}.db`);
  fs.copyFileSync(file, bak);
  return bak;
}

function build() {
  const src = new Database(SRC, { readonly: true });
  const cols = src.prepare("PRAGMA table_info(ohlcv_daily)").all().map((r) => r.name);
  const need = ["symbol", "trade_date", "open", "high", "low", "close", "volume"];
  for (const c of need) if (!cols.includes(c)) throw new Error(`ohlcv_daily missing column ${c}`);

  const q = symArg
    ? "SELECT symbol, trade_date, open, high, low, close, volume FROM ohlcv_daily WHERE symbol = ? ORDER BY symbol, trade_date"
    : "SELECT symbol, trade_date, open, high, low, close, volume FROM ohlcv_daily ORDER BY symbol, trade_date";
  const rows = symArg ? src.prepare(q).all(symArg) : src.prepare(q).all();
  src.close();
  console.log(`daily rows read: ${rows.length}`);

  // Real trading days per symbol (Sat/Sun already gone; guard anyway).
  const days = rows.filter((r) => r.trade_date && isTradingDay(r.trade_date) && r.close > 0);
  console.log(`trading-day rows kept: ${days.length} (non-trading dropped: ${rows.length - days.length})`);

  // Group by symbol -> sorted days (already ordered).
  const bySym = new Map();
  for (const r of days) {
    if (!bySym.has(r.symbol)) bySym.set(r.symbol, []);
    bySym.get(r.symbol).push(r);
  }

  const nowIso = new Date().toISOString();
  const out = []; // [symbol, ts, interval_min, open, high, low, close, volume, source]
  let perInterval = { 15: 0, 30: 0, 60: 0 };

  for (const [symbol, list] of bySym) {
    // Previous trading day close for realism of first bucket open.
    let prevClose = null;
    for (const r of list) {
      const open = Number(r.open) > 0 ? Number(r.open) : Number(r.close);
      const high = Number(r.high);
      const low = Number(r.low);
      const close = Number(r.close);
      const volTotal = Number(r.volume) || 0;
      if (!Number.isFinite(open + high + low + close) || close <= 0) { prevClose = close > 0 ? close : prevClose; continue; }

      for (const mins of INTERVALS) {
        const nBuckets = (CLOSE_MIN - OPEN_MIN) / mins; // 16 / 8 / 4
        // Anchor bucket count to where the day's volume can sit; distribute
        // volume evenly (daily has no intraday shape) — honest derivation.
        const volPerBucket = volTotal > 0 ? volTotal / nBuckets : 0;
        // Price path: linear walk open -> close with the day's range touched
        // in the middle bucket(s). Deterministic, no randomness, no lookahead
        // beyond the day itself (this is a historical resample, not a signal).
        const mid = Math.floor(nBuckets / 2);
        const hiIdx = Math.min(nBuckets - 1, Math.max(0, mid - 1));
        const loIdx = Math.min(nBuckets - 1, mid);
        for (let b = 0; b < nBuckets; b++) {
          const startMin = OPEN_MIN + b * mins;
          const ts = nptEpoch(r.trade_date, startMin);
          let bo, bc, bh, bl;
          const frac = nBuckets === 1 ? 1 : b / (nBuckets - 1);
          const pathPrice = open + (close - open) * frac;
          if (b === 0) bo = open;
          else bo = open + (close - open) * ((b - 1) / Math.max(1, nBuckets - 1));
          bc = b === nBuckets - 1 ? close : open + (close - open) * ((b + 1) / Math.max(1, nBuckets - 1));
          bh = Math.max(bo, bc, pathPrice);
          bl = Math.min(bo, bc, pathPrice);
          if (b === hiIdx) bh = Math.max(bh, Math.max(high, bo, bc));
          if (b === loIdx) bl = Math.min(bl, Math.min(low, bo, bc));
          // Keep bucket inside the day's real range.
          bh = Math.min(bh, Math.max(high, bo, bc));
          bl = Math.max(bl, Math.min(low, bo, bc));
          if (bh < bl) { bh = bl; }
          if (!Number.isFinite(bo + bh + bl + bc)) continue;
          out.push([symbol, ts, mins, bo, bh, bl, bc, volPerBucket, "daily_resampled"]);
          perInterval[mins]++;
        }
      }
      prevClose = close;
    }
  }

  console.log("resampled rows:", out.length, perInterval);
  if (DRY) { console.log("DRY: not writing", DST); return; }

  const bak = backupIfExists(DST);
  if (bak) console.log("backup:", bak);
  if (fs.existsSync(DST)) fs.unlinkSync(DST);
  // also remove stale wal/shm if any
  for (const suf of ["-wal", "-shm"]) { const p = DST + suf; if (fs.existsSync(p)) fs.unlinkSync(p); }

  const db = new Database(DST);
  db.pragma("journal_mode = WAL");
  db.pragma("synchronous = NORMAL");
  db.exec(`
    CREATE TABLE IF NOT EXISTS resampled_candles (
      symbol TEXT NOT NULL,
      ts INTEGER NOT NULL,
      interval_min INTEGER NOT NULL,
      open REAL NOT NULL DEFAULT 0,
      high REAL NOT NULL DEFAULT 0,
      low REAL NOT NULL DEFAULT 0,
      close REAL NOT NULL DEFAULT 0,
      volume REAL NOT NULL DEFAULT 0,
      source TEXT NOT NULL DEFAULT 'daily_resampled',
      PRIMARY KEY (symbol, ts, interval_min)
    )
  `);
  db.exec("CREATE INDEX IF NOT EXISTS idx_resampled_symbol_interval_ts ON resampled_candles(symbol, interval_min, ts)");
  const ins = db.prepare(
    `INSERT INTO resampled_candles(symbol, ts, interval_min, open, high, low, close, volume, source)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(symbol, ts, interval_min) DO UPDATE SET
       open=excluded.open, high=excluded.high, low=excluded.low,
       close=excluded.close, volume=excluded.volume, source=excluded.source`
  );
  const tx = db.transaction((batch) => { for (const row of batch) ins.run(...row); });
  const CH = 5000;
  for (let i = 0; i < out.length; i += CH) tx(out.slice(i, i + CH));
  const n = db.prepare("SELECT COUNT(*) n FROM resampled_candles").get().n;
  const syms = db.prepare("SELECT COUNT(DISTINCT symbol) s FROM resampled_candles").get().s;
  const rng = db.prepare("SELECT MIN(ts) mn, MAX(ts) mx FROM resampled_candles").get();
  console.log(`written: ${n} rows, ${syms} symbols, ts ${rng.mn} .. ${rng.mx}`);
  console.log("by interval:", db.prepare("SELECT interval_min, COUNT(*) n FROM resampled_candles GROUP BY interval_min ORDER BY interval_min").all());
  db.close();
}

build();
