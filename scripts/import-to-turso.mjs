#!/usr/bin/env node
/**
 * Import the local SQLite files into Turso (libSQL) databases.
 *
 * Usage (with TURSO_DATABASE_URL / TURSO_AUTH_TOKEN for darisir, and
 * CHART_TURSO_DATABASE_URL / CHART_TURSO_AUTH_TOKEN for chart):
 *   node scripts/import-to-turso.mjs            # both databases
 *   node scripts/import-to-turso.mjs darisir
 *   node scripts/import-to-turso.mjs chart
 *
 * What it does:
 *  - Reads every table from the local file (data/darisir.db / data/chart.db).
 *  - Creates the same tables remotely (same CREATE statements, sqlite dialect).
 *  - Copies rows in batches with INSERT OR IGNORE so re-runs never duplicate.
 *  - Prints row counts before/after so you can see nothing was lost.
 *
 * Safe to re-run. It never deletes remote rows.
 */
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@libsql/client";
import Database from "better-sqlite3";

const which = process.argv[2] || "both";

async function importDb({ name, file, url, token }) {
  if (!url || !token) {
    console.log(`[${name}] SKIP — set ${name === "darisir" ? "TURSO_DATABASE_URL/TURSO_AUTH_TOKEN" : "CHART_TURSO_DATABASE_URL/CHART_TURSO_AUTH_TOKEN"}`);
    return;
  }
  const localPath = path.join(process.cwd(), file);
  if (!fs.existsSync(localPath)) {
    console.log(`[${name}] SKIP — local file not found: ${localPath}`);
    return;
  }
  const local = new Database(localPath, { readonly: true });
  const remote = createClient({ url, authToken: token });

  const tables = local
    .prepare("SELECT name, sql FROM sqlite_master WHERE type='table' AND sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all();

  for (const t of tables) {
    const sql = String(t.sql).replace(/^CREATE TABLE/, "CREATE TABLE IF NOT EXISTS");
    await remote.execute(sql);
  }
  // Indexes (best-effort: some are partial/expression indexes that libsql accepts as-is)
  const indexes = local
    .prepare("SELECT sql FROM sqlite_master WHERE type='index' AND sql IS NOT NULL")
    .all();
  for (const ix of indexes) {
    try { await remote.execute(String(ix.sql).replace(/^CREATE INDEX/, "CREATE INDEX IF NOT EXISTS").replace(/^CREATE UNIQUE INDEX/, "CREATE UNIQUE INDEX IF NOT EXISTS")); } catch { /* index optional */ }
  }

  let totalCopied = 0;
  for (const t of tables) {
    const name2 = t.name;
    const cols = local.prepare(`PRAGMA table_info(${name2})`).all().map((c) => c.name);
    if (!cols.length) continue;
    const placeholders = cols.map(() => "?").join(",");
    const colList = cols.map((c) => `"${c}"`).join(",");
    const rows = local.prepare(`SELECT ${colList} FROM "${name2}"`).all();
    if (!rows.length) { console.log(`[${name}] ${name2}: 0 rows`); continue; }
    const BATCH = 500;
    for (let i = 0; i < rows.length; i += BATCH) {
      const chunk = rows.slice(i, i + BATCH);
      const batch = chunk.map((r) => ({
        sql: `INSERT OR IGNORE INTO "${name2}" (${colList}) VALUES (${placeholders})`,
        args: cols.map((c) => {
          const v = r[c];
          if (v === null || v === undefined) return null;
          if (typeof v === "bigint") return Number(v);
          if (Buffer.isBuffer(v)) return v;
          return v;
        }),
      }));
      await remote.batch(batch, "write");
    }
    const after = await remote.execute(`SELECT COUNT(*) AS n FROM "${name2}"`);
    console.log(`[${name}] ${name2}: local ${rows.length} -> remote ${after.rows[0]?.n}`);
    totalCopied += rows.length;
  }
  console.log(`[${name}] DONE — ${totalCopied} rows copied.`);
  local.close();
}

const jobs = [];
if (which === "both" || which === "darisir") {
  jobs.push(importDb({
    name: "darisir",
    file: "data/darisir.db",
    url: process.env.TURSO_DATABASE_URL,
    token: process.env.TURSO_AUTH_TOKEN,
  }));
}
if (which === "both" || which === "chart") {
  jobs.push(importDb({
    name: "chart",
    file: "data/chart.db",
    url: process.env.CHART_TURSO_DATABASE_URL,
    token: process.env.CHART_TURSO_AUTH_TOKEN,
  }));
}
await Promise.all(jobs);
