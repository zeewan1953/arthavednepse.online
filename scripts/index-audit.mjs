/**
 * Read-only index audit. Usage: node scripts/index-audit.mjs
 */
import { readFileSync } from "node:fs";
import { createClient } from "@libsql/client";

const env = {};
for (const line of readFileSync(new URL("../.env.local", import.meta.url), "utf8").split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
const db = createClient({ url: env.TURSO_DATABASE_URL, authToken: env.TURSO_AUTH_TOKEN });

const tables = ["ohlcv_daily", "stock_daily_ohlcv", "stocks", "market_live", "index_daily", "paper_order", "paper_trade_plan", "paper_trade_history", "floorsheet_trades", "brokers"];
const rows = await db.execute(
  `SELECT name, tbl_name, sql FROM sqlite_master WHERE type='index' AND tbl_name IN (${tables.map(() => "?").join(",")}) ORDER BY tbl_name, name`,
  tables,
).catch(() => ({ rows: [] }));
console.log("indexes:");
for (const r of rows.rows) console.log(`  ${r.tbl_name} :: ${r.name}`);

// Which columns the hot queries filter on, and does an index start with them?
const plans = [
  ["ohlcv_daily.symbol+date", "EXPLAIN QUERY PLAN SELECT symbol, trade_date, close FROM ohlcv_daily WHERE symbol = ? AND trade_date <= ? ORDER BY trade_date DESC LIMIT 2", ["NABIL", "2026-12-22"]],
  ["stock_daily_ohlcv.symbol+date", "EXPLAIN QUERY PLAN SELECT symbol, tradeDate, close FROM stock_daily_ohlcv WHERE symbol = ? ORDER BY tradeDate DESC LIMIT 2", ["NABIL"]],
  ["index_daily.date", "EXPLAIN QUERY PLAN SELECT indexName, close FROM index_daily WHERE tradeDate = (SELECT MAX(tradeDate) FROM index_daily)", []],
  ["paper_order.pending", "EXPLAIN QUERY PLAN SELECT id FROM paper_order WHERE status = 'PENDING'", []],
  ["plan.open", "EXPLAIN QUERY PLAN SELECT trade_uid FROM paper_trade_plan WHERE symbol = ? AND lifecycle_status NOT IN ('CLOSED')", ["NABIL"]],
];
for (const [label, sql, args] of plans) {
  try {
    const p = await db.execute({ sql, args });
    console.log(`\n${label}:`);
    for (const r of p.rows) console.log("  " + (r.detail ?? JSON.stringify(r)));
  } catch (e) {
    console.log(`\n${label}: ${e.message}`);
  }
}
