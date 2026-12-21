import { createClient } from "@libsql/client";
import { readFileSync } from "node:fs";

const env = readFileSync(".env.local", "utf8");
const get = (k) => env.match(new RegExp(`^${k}=(.+)$`, "m"))?.[1]?.trim();

// Prefer the main DB, fall back to CHART_*.
const url = get("TURSO_DATABASE_URL") || get("CHART_TURSO_DATABASE_URL");
const token = get("TURSO_AUTH_TOKEN") || get("CHART_TURSO_AUTH_TOKEN");
if (!url) {
  console.error("No database URL found in .env.local");
  process.exit(1);
}

const c = createClient({ url, authToken: token });

// Tables that hold paper / shadow trading rows for the engines.
const TABLES = [
  "mercury_paper",
  "venus_paper",
  "earth_paper",
  // Child rows first, so foreign keys do not block the deletes.
  "algo_strategy_positions",
  "trade_lifecycle_event",
  "paper_trade_history",
  "paper_trade_plan",
  "paper_positions",
  "paper_accounts",
];

const existing = new Set(
  (await c.execute("SELECT name FROM sqlite_master WHERE type='table'")).rows.map(
    (r) => r.name,
  ),
);

let total = 0;
for (const t of TABLES) {
  if (!existing.has(t)) {
    console.log(`skip   ${t} (no table)`);
    continue;
  }
  const { rows } = await c.execute(`SELECT COUNT(*) AS n FROM ${t}`);
  const n = Number(rows[0].n);
  try {
    await c.execute(`DELETE FROM ${t}`);
    total += n;
    console.log(`cleared ${t}: ${n} rows`);
  } catch (e) {
    console.error(`failed  ${t}: ${e?.message}`);
    process.exitCode = 1;
  }
}

// Remove the old local scanner paper db if it is still around.
import { existsSync, unlinkSync } from "node:fs";
const f = "data/axion_scanner_paper.db";
if (existsSync(f)) {
  unlinkSync(f);
  console.log(`removed ${f}`);
}

console.log(`done, ${total} rows removed`);
c.close();
