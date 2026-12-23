/**
 * Read-only: what index rows are stored, and which one is newest?
 * Usage: node scripts/peek-index.mjs
 */
import { readFileSync } from "node:fs";
import { createClient } from "@libsql/client";

const env = {};
for (const line of readFileSync(new URL("../.env.local", import.meta.url), "utf8").split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}

const db = createClient({
  url: env.TURSO_DATABASE_URL ?? env.TURSO_URL,
  authToken: env.TURSO_AUTH_TOKEN ?? env.TURSO_TOKEN,
});

const idx = await db.execute(`SELECT tradeDate, indexName, close, high, low, change, perChange
  FROM index_daily WHERE UPPER(indexName) LIKE 'NEPSE%' ORDER BY tradeDate DESC LIMIT 8`);
console.log("index_daily NEPSE (newest first):");
for (const r of idx.rows) console.log(r.tradeDate, "|", r.indexName, "| close", r.close, "| chg", r.change, "|", r.high, "-", r.low);

const maxDay = await db.execute(`SELECT MAX(tradeDate) AS d FROM index_daily`);
console.log("newest index_daily day:", maxDay.rows[0]?.d);

const live = await db.execute(`SELECT symbol, source, ltp, pct, updated_at FROM market_live WHERE UPPER(symbol) = 'NEPSE' LIMIT 5`).catch((e) => ({ rows: [], err: String(e) }));
console.log("\nmarket_live NEPSE:", live.rows?.length ? live.rows : live.err ?? "none");

const stocks = await db.execute(`SELECT MAX(updated_at) AS t, COUNT(*) AS n FROM stocks`).catch(() => ({ rows: [] }));
console.log("\nstocks newest update:", stocks.rows?.[0]);
