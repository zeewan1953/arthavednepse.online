// Chunked, resumable upload for the two big tables that keep getting cut off.
// Usage:
//   node scripts/turso_chunk.mjs floorsheet <offset> <limit>
//   node scripts/turso_chunk.mjs ohlcv      <offset> <limit>
// Env: reads scripts/turso.env.local (same file as the other sync scripts).
// floorsheet_trades has no PK, so chunks append in local rowid order:
// start at offset 0 only after clearing the remote table once (clear flag below).
import { createClient } from "@libsql/client";
import Database from "better-sqlite3";
import fs from "node:fs";

const envText = fs.existsSync("scripts/turso.env.local")
  ? fs.readFileSync("scripts/turso.env.local", "utf8")
  : fs.readFileSync(".env.local", "utf8");
for (const line of envText.split("\n")) {
  const m = line.match(/^([A-Z_]+)=(.*)$/);
  if (m) process.env[m[1]] = m[2];
}
const mode = process.argv[2];
const offset = Math.max(0, parseInt(process.argv[3] || "0", 10) || 0);
const limit = Math.max(1, parseInt(process.argv[4] || "20000", 10) || 20000);
if (!["floorsheet", "ohlcv"].includes(mode)) { console.error("usage: node scripts/turso_chunk.mjs [floorsheet|ohlcv] <offset> <limit>"); process.exit(1); }

const isFloorsheet = mode === "floorsheet";
const file = isFloorsheet ? "data/darisir.db" : "data/chart.db";
const table = isFloorsheet ? "floorsheet_trades" : "ohlcv_daily";
const url = process.env.TURSO_DATABASE_URL;
const token = process.env.TURSO_AUTH_TOKEN;
if (!url || !token) { console.error("missing TURSO env"); process.exit(1); }

const local = new Database(file, { readonly: true });
const remote = createClient({ url, authToken: token });
function q(n) { return '"' + String(n).replaceAll('"', '""') + '"'; }

const cols = local.prepare(`PRAGMA table_info(${q(table)})`).all().map(r => r.name);
if (!cols.length) { console.error("no such table", table); process.exit(1); }
const total = local.prepare(`SELECT COUNT(*) n FROM ${q(table)}`).get().n;
console.log(`${mode} table=${table} total=${total} offset=${offset} limit=${limit}`);

if (isFloorsheet) {
  if (offset === 0) {
    console.log("offset 0 -> clearing remote floorsheet_trades first");
    await remote.execute(`DELETE FROM ${q(table)}`);
  } else {
    const rc = await remote.execute(`SELECT COUNT(*) n FROM ${q(table)}`);
    console.log(`remote count before chunk: ${rc.rows[0].n} (expected >= ${offset})`);
  }
}

// Order by rowid for floorsheet (stable local order); ohlcv_daily has a PK,
// order by its first PK column if present so chunks are deterministic.
const pkCols = local.prepare(`PRAGMA table_info(${q(table)})`).all().filter(c => c.pk > 0).map(c => c.name);
const orderBy = isFloorsheet ? "rowid" : (pkCols.length ? pkCols.map(q).join(",") : "rowid");
const rows = local.prepare(`SELECT * FROM ${q(table)} ORDER BY ${orderBy} LIMIT ? OFFSET ?`).all(limit, offset);
console.log(`fetched ${rows.length} rows from local`);
if (!rows.length) { console.log("DONE no rows"); local.close(); process.exit(0); }

const colList = cols.map(q).join(",");
const ph = cols.map(() => "?").join(",");
const ins = `${isFloorsheet ? "INSERT" : "INSERT OR REPLACE"} INTO ${q(table)} (${colList}) VALUES (${ph})`;
const BATCH = 400;
let buf = [], done = 0;
const t0 = Date.now();
const flush = async () => {
  if (!buf.length) return;
  await remote.batch(buf.map(r => ({ sql: ins, args: cols.map(c => r[c] ?? null) })), "write");
  done += buf.length; buf = [];
  console.log(`  sent ${done}/${rows.length} (${Date.now() - t0}ms)`);
};
for (const row of rows) { buf.push(row); if (buf.length >= BATCH) await flush(); }
await flush();
const rc2 = await remote.execute(`SELECT COUNT(*) n FROM ${q(table)}`);
console.log(`CHUNK_DONE ${mode} offset=${offset} sent=${done} remote_count=${rc2.rows[0].n} next_offset=${offset + done}`);
local.close();
