// Copy verified ShareHub history into the chart database (data/chart.db).
// Uses INSERT ... ON CONFLICT DO UPDATE on (symbol, trade_date), so a rerun
// never duplicates rows. Existing chart rows are never deleted.
import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const histPath = path.join(root, "data", "historical_market.db");
const chartPath = path.join(root, "data", "chart.db");
if (!fs.existsSync(histPath)) { console.error("missing", histPath); process.exit(1); }
if (!fs.existsSync(chartPath)) { console.error("missing", chartPath); process.exit(1); }

const hist = new Database(histPath, { readonly: true });
const chart = new Database(chartPath);
chart.pragma("journal_mode = WAL");

const rows = hist.prepare(`
  SELECT symbol, date AS tradeDate, open, high, low, close, volume, turnover, transactions AS trades, source
  FROM historical_ohlcv
  WHERE quality_status != 'quarantined'
    AND open IS NOT NULL AND high IS NOT NULL AND low IS NOT NULL AND close IS NOT NULL
    AND close > 0 AND high >= low
  ORDER BY symbol, date
`).all();
hist.close();

const now = new Date().toISOString();
const stmt = chart.prepare(`
  INSERT INTO ohlcv_daily (symbol, trade_date, open, high, low, close, prev_close, volume, turnover, trades, source, fetched_at, status)
  VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, 'ok')
  ON CONFLICT(symbol, trade_date) DO UPDATE SET
    open = excluded.open, high = excluded.high, low = excluded.low, close = excluded.close,
    volume = excluded.volume, turnover = excluded.turnover, trades = excluded.trades,
    source = excluded.source, fetched_at = excluded.fetched_at, status = 'ok'
`);
const tx = chart.transaction((list) => {
  let n = 0;
  for (const r of list) {
    stmt.run(r.symbol, r.tradeDate, r.open, r.high, r.low, r.close, r.volume, r.turnover, r.trades, "sharehub:" + (r.source || ""), now);
    n++;
  }
  return n;
});
const written = tx(rows);
const stats = chart.prepare("SELECT COUNT(DISTINCT symbol) s, COUNT(*) n, MIN(trade_date) mn, MAX(trade_date) mx FROM ohlcv_daily").get();
console.log(JSON.stringify({ written, ...stats }));
chart.close();
