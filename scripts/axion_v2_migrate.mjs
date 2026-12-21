import { createClient } from "@libsql/client";
import path from "node:path";
const db = createClient({ url: "file:" + path.join(process.cwd(), "data", "darisir.db").replace(/\\/g, "/") });
const stmts = [
`CREATE TABLE IF NOT EXISTS scan_runs (id TEXT PRIMARY KEY, ts INTEGER NOT NULL, universe_size INTEGER, excluded_count INTEGER, regime TEXT, top_count INTEGER)`,
`CREATE TABLE IF NOT EXISTS scan_scores (id INTEGER PRIMARY KEY AUTOINCREMENT, scan_id TEXT, symbol TEXT, sector TEXT, total INTEGER, breakdown TEXT, setup TEXT, trigger_price REAL, created_at INTEGER)`,
`CREATE TABLE IF NOT EXISTS watchlist_top20 (id INTEGER PRIMARY KEY AUTOINCREMENT, scan_id TEXT, rank INTEGER, symbol TEXT, sector TEXT, score INTEGER, setup TEXT, trigger_price REAL, stop_price REAL, target1 REAL, target2 REAL, created_at INTEGER)`,
`CREATE TABLE IF NOT EXISTS pending_orders (id TEXT PRIMARY KEY, scan_id TEXT, symbol TEXT, trigger_price REAL, max_entry_price REAL, expires_at INTEGER, setup TEXT, score INTEGER, stop REAL, target1 REAL, target2 REAL, risk_amount REAL, status TEXT, created_at INTEGER)`,
`CREATE TABLE IF NOT EXISTS paper_account (id INTEGER PRIMARY KEY AUTOINCREMENT, starting_capital REAL, cash REAL, created_at INTEGER, reset_count INTEGER DEFAULT 0)`,
`CREATE TABLE IF NOT EXISTS paper_positions (id TEXT PRIMARY KEY, symbol TEXT, entry_price REAL, quantity INTEGER, stop_current REAL, stage INTEGER, target1 REAL, target2 REAL, opened_at INTEGER, status TEXT)`,
`CREATE TABLE IF NOT EXISTS paper_fills (id INTEGER PRIMARY KEY AUTOINCREMENT, order_id TEXT, symbol TEXT, side TEXT, price REAL, quantity INTEGER, slippage REAL, fees REAL, ts INTEGER)`,
`CREATE TABLE IF NOT EXISTS paper_trades (id TEXT PRIMARY KEY, symbol TEXT, entry_price REAL, exit_price REAL, quantity INTEGER, pnl REAL, r_multiple REAL, exit_reason TEXT, opened_at INTEGER, closed_at INTEGER)`,
`CREATE TABLE IF NOT EXISTS stop_history (id INTEGER PRIMARY KEY AUTOINCREMENT, position_id TEXT, old_stop REAL, new_stop REAL, reason TEXT, ts INTEGER)`,
`CREATE TABLE IF NOT EXISTS equity_curve (id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT, equity REAL, drawdown REAL)`,
`CREATE TABLE IF NOT EXISTS regime_log (id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT, regime TEXT, breadth REAL, index_close REAL)`,
`CREATE TABLE IF NOT EXISTS job_runs (id TEXT PRIMARY KEY, job TEXT, started_at INTEGER, finished_at INTEGER, status TEXT, error TEXT)`,
`CREATE TABLE IF NOT EXISTS decision_log (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT, decision TEXT, reason_code TEXT, payload TEXT, ts INTEGER)`,
`CREATE TABLE IF NOT EXISTS config_snapshots (id TEXT PRIMARY KEY, config TEXT, created_at INTEGER)`,
];
for (const s of stmts) { await db.execute(s); console.log("ok:", s.slice(0,60)); }
await db.close();
console.log("v2 migration done");