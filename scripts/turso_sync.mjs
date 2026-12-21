// Sync local SQLite DBs -> Turso (libSQL) over HTTP.
// Usage:
//   node scripts/turso_sync.mjs app    -> data/darisir.db   -> TURSO_DATABASE_URL
//   node scripts/turso_sync.mjs chart  -> data/chart.db     -> CHART_TURSO_DATABASE_URL
//   node scripts/turso_sync.mjs broker -> data/broker_history.db -> BROKER_TURSO_DATABASE_URL
//
// Idempotent: CREATE TABLE IF NOT EXISTS + INSERT OR REPLACE / UPSERT by PK.
// Large tables (intraday_candles, floorsheet_trades, ohlcv_daily) are copied
// in batches of 500 rows with concurrent executes. Re-runs only rewrite rows
// whose PK conflicts (replace), so a second run is safe but still full-size.
//
// Requires env: TURSO_DATABASE_URL + TURSO_AUTH_TOKEN (app),
//               CHART_TURSO_DATABASE_URL + CHART_TURSO_AUTH_TOKEN (chart),
//               BROKER_TURSO_DATABASE_URL + BROKER_TURSO_AUTH_TOKEN (broker, optional fallback to TURSO_*)
import { createClient } from "@libsql/client";
import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

const which = process.argv[2] || "app";
const conf = {
  app:    { file: "data/darisir.db",        url: process.env.TURSO_DATABASE_URL,       token: process.env.TURSO_AUTH_TOKEN },
  chart:  { file: "data/chart.db",          url: process.env.CHART_TURSO_DATABASE_URL, token: process.env.CHART_TURSO_AUTH_TOKEN },
  broker: { file: "data/broker_history.db", url: process.env.BROKER_TURSO_DATABASE_URL || process.env.TURSO_DATABASE_URL, token: process.env.BROKER_TURSO_AUTH_TOKEN || process.env.TURSO_AUTH_TOKEN },
}[which];
if (!conf) { console.error("usage: node scripts/turso_sync.mjs [app|chart|broker]"); process.exit(1); }
if (!conf.url || !conf.token) { console.error(`missing env for ${which}`); process.exit(1); }
if (!fs.existsSync(conf.file)) { console.error("missing local file", conf.file); process.exit(1); }

const local = new Database(conf.file, { readonly: true });
const remote = createClient({ url: conf.url, authToken: conf.token });

function qident(name) { return '"' + String(name).replaceAll('"', '""') + '"'; }

const tables = local.prepare("SELECT type,name,sql FROM sqlite_master WHERE type IN ('table','index') AND name NOT LIKE 'sqlite_%' ORDER BY CASE type WHEN 'table' THEN 0 ELSE 1 END, name").all();
const stmts = tables.filter(t => t.sql).map(t => t.sql);
console.log(`[${which}] ${path.resolve(conf.file)} -> ${conf.url.replace(/:\/\//,'://***@')}: ${stmts.length} schema stmts`);
for (const s of stmts) {
  try { await remote.execute(s); } catch(e) { console.log("  schema warn:", e.message?.slice(0,160)); }
}

const dataTables = local.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(r=>r.name);
const BATCH = 400;
// Tables WITHOUT a primary key (append-only logs/history) cannot use
// INSERT OR REPLACE — re-running would duplicate every row. For those we
// clear the remote table first, then insert the local copy once.
// Tables WITH a PK rely on OR REPLACE (idempotent, no duplicates ever).
const pkOf = (t) => local.prepare(`PRAGMA table_info(${qident(t)})`).all().filter(c=>c.pk>0).map(c=>c.name);
// Optional 3rd arg: only sync listed tables (comma separated)
const only = process.argv[3] ? process.argv[3].split(",").map(s=>s.trim()).filter(Boolean) : null;
for (const t of dataTables) {
  if (only && !only.includes(t)) continue;
  const cols = local.prepare(`PRAGMA table_info(${qident(t)})`).all().map(r=>r.name);
  if (!cols.length) continue;
  const colList = cols.map(qident).join(",");
  const placeholders = cols.map(()=>"?").join(",");
  const count = local.prepare(`SELECT COUNT(*) AS n FROM ${qident(t)}`).get().n;
  if (!count) { console.log(`  ${t}: 0 rows`); continue; }
  const hasPk = pkOf(t).length > 0;
  if (!hasPk) {
    console.log(`  ${t}: no PK -> clearing remote first (was duplicated by earlier runs)`);
    await remote.execute(`DELETE FROM ${qident(t)}`);
  }
  const t0 = Date.now();
  const ins = `INSERT OR REPLACE INTO ${qident(t)} (${colList}) VALUES (${placeholders})`;
  const rows = local.prepare(`SELECT * FROM ${qident(t)}`).iterate();
  let buf = [], done = 0;
  const flush = async () => {
    if (!buf.length) return;
    const reqs = buf.map(row => ({ sql: ins, args: cols.map(c => row[c] ?? null) }));
    // libsql batch: array of statements
    await remote.batch(reqs, "write");
    done += buf.length; buf = [];
  };
  for (const row of rows) { buf.push(row); if (buf.length >= BATCH) await flush(); }
  await flush();
  console.log(`  ${t}: ${done}/${count} rows in ${Date.now()-t0}ms`);
}
local.close();
console.log(`[${which}] DONE`);
