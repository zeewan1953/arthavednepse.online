#!/usr/bin/env node
/**
 * Read-only: compare the canonical benchmark's session list with stock coverage.
 *
 *  - "Index sessions without stocks": dates the NEPSE INDEX traded but the
 *    stock table has no (or very few) bars -> a real data gap for ranking.
 *  - "Holiday-list dates the index did trade": dates the app's holiday list
 *    marks closed but the index history shows a session -> the list is wrong.
 *
 * Usage: node scripts/audit-session-coverage.mjs [from] [to]
 */
import fs from "node:fs";
import path from "node:path";

function loadEnvLocal() {
  const p = path.join(process.cwd(), ".env.local");
  if (!fs.existsSync(p)) return;
  for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

async function openStore() {
  loadEnvLocal();
  const url = process.env.CHART_TURSO_DATABASE_URL;
  const token = process.env.CHART_TURSO_AUTH_TOKEN;
  if (url && token) {
    const { createClient } = await import("@libsql/client");
    const c = createClient({ url, authToken: token });
    return async (sql, args = []) => (await c.execute({ sql, args })).rows;
  }
  const { default: Database } = await import("better-sqlite3");
  const db = new Database(path.join(process.cwd(), "data", "chart.db"), { readonly: true });
  return async (sql, args = []) => db.prepare(sql).all(...args);
}

const iso = (d) => d.toISOString().slice(0, 10);
const addDays = (isoDate, n) => iso(new Date(new Date(`${isoDate}T00:00:00Z`).getTime() + n * 86400000));

async function main() {
  const q = await openStore();
  const to = iso(new Date());
  const from = process.argv[2] || "2026-01-01";
  const end = process.argv[3] || to;

  const idx = new Set(
    (await q(
      `SELECT DISTINCT trade_date d FROM ohlcv_daily
       WHERE symbol = 'NEPSE INDEX' AND trade_date >= ? AND trade_date <= ?`,
      [from, end],
    )).map((r) => String(r.d)),
  );

  const stocks = new Map(
    (await q(
      `SELECT trade_date d, COUNT(*) n FROM ohlcv_daily
       WHERE trade_date >= ? AND trade_date <= ? AND UPPER(symbol) NOT LIKE '%NEPSE%'
       GROUP BY trade_date`,
      [from, end],
    )).map((r) => [String(r.d), Number(r.n)]),
  );

  const counts = [...stocks.values()].sort((a, b) => a - b);
  const median = counts.length ? counts[Math.floor(counts.length / 2)] : 0;
  console.log(`Benchmark sessions ${from}..${end}: ${idx.size}; median stock rows/session: ${median}`);

  const gaps = [];
  for (const d of [...idx].sort()) {
    const n = stocks.get(d) ?? 0;
    if (n < median * 0.5) gaps.push(`${d} (${n} stocks)`);
  }
  console.log(`\nIndex sessions with < 50% stock coverage (${gaps.length}):`);
  for (const g of gaps) console.log("  " + g);

  // Dates the app's holiday list marks closed, but the benchmark traded.
  const HOLIDAYS = new Set([
    "2026-01-11", "2026-01-15", "2026-01-29", "2026-02-19", "2026-02-26",
    "2026-03-08", "2026-03-14", "2026-03-28", "2026-04-14", "2026-04-17",
    "2026-05-01", "2026-05-12", "2026-05-29", "2026-08-15", "2026-08-26",
    "2026-09-17", "2026-09-19", "2026-10-02", "2026-10-03", "2026-10-04",
    "2026-10-05", "2026-10-06", "2026-10-20", "2026-10-21", "2026-10-22",
    "2026-10-23", "2026-10-24", "2026-11-08", "2026-11-15", "2026-12-25", "2026-12-30",
  ]);
  const wrong = [...idx].filter((d) => HOLIDAYS.has(d)).sort();
  console.log(`\nHoliday-list dates that the benchmark shows as sessions (${wrong.length}): ${wrong.join(", ") || "none"}`);

  // Sessions the benchmark skipped inside a normal Mon-Fri week (holidays not in the list).
  const skipped = [];
  for (let d = from; d <= end; d = addDays(d, 1)) {
    const dow = new Date(`${d}T12:00:00+05:45`).getUTCDay();
    if (dow === 0 || dow === 6) continue;
    if (!idx.has(d)) skipped.push(d);
  }
  console.log(`\nWeekdays without a benchmark session (closures, listed or not) (${skipped.length}): ${skipped.join(", ")}`);
}

main().catch((e) => {
  console.error("audit failed:", e.message);
  process.exit(1);
});
