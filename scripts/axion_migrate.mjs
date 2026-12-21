import { createClient } from "@libsql/client";
import path from "node:path";
const db = createClient({ url: "file:" + path.join(process.cwd(), "data", "darisir.db").replace(/\\/g, "/") });
const stmts = [
`CREATE TABLE IF NOT EXISTS engine_registry (id TEXT PRIMARY KEY, name TEXT, status TEXT, version TEXT, params_hash TEXT, created_at TEXT, updated_at TEXT)`,
`CREATE TABLE IF NOT EXISTS gate_results (id INTEGER PRIMARY KEY AUTOINCREMENT, engine_id TEXT, criterion TEXT, threshold TEXT, actual TEXT, pass INTEGER, evaluated_at TEXT)`,
`CREATE TABLE IF NOT EXISTS change_log (id INTEGER PRIMARY KEY AUTOINCREMENT, type TEXT, entity TEXT, message TEXT, payload TEXT, created_at TEXT, read_by TEXT)`,
`CREATE TABLE IF NOT EXISTS research_runs (id INTEGER PRIMARY KEY AUTOINCREMENT, hypothesis TEXT, result TEXT, created_at TEXT)`,
`CREATE TABLE IF NOT EXISTS agent_runs (id INTEGER PRIMARY KEY AUTOINCREMENT, agent TEXT, status TEXT, duration_ms INTEGER, error TEXT, created_at TEXT)`,
`CREATE TABLE IF NOT EXISTS data_health (id INTEGER PRIMARY KEY AUTOINCREMENT, metric TEXT, value TEXT, created_at TEXT)`,
`CREATE TABLE IF NOT EXISTS signal_log (id INTEGER PRIMARY KEY AUTOINCREMENT, engine TEXT, version TEXT, params_hash TEXT, symbol TEXT, signal TEXT, created_at TEXT)`,
];
for (const s of stmts) { await db.execute(s); console.log("ok:", s.slice(0,60)); }
await db.close();
console.log("migration done");
