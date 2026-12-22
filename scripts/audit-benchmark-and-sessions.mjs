#!/usr/bin/env node
/**
 * Read-only audit of the chart database:
 *  1. Every NEPSE benchmark spelling that exists, with first/last bar and count.
 *  2. Per-session coverage (how many symbols have a bar) for the last 90 days.
 *  3. Trading sessions that the calendar expects but the store has no bars for.
 *
 * Trading calendar rule is the app's own (src/lib/charting/calendar.ts):
 * Mon-Fri from 2026-04-06, minus the listed public holidays.
 *
 * Usage: node scripts/audit-benchmark-and-sessions.mjs [fromDate] [toDate]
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

const HOLIDAYS = new Set([
  "2026-01-11", "2026-01-15", "2026-01-29", "2026-02-19", "2026-02-26",
  "2026-03-08", "2026-03-14", "2026-03-28", "2026-04-14", "2026-04-17",
  "2026-05-01", "2026-05-12", "2026-05-29", "2026-08-15", "2026-08-26",
  "2026-09-17", "2026-09-19", "2026-10-02", "2026-10-03", "2026-10-04",
  "2026-10-05", "2026-10-06", "2026-10-20", "2026-10-21", "2026-10-22",
  "2026-10-23", "2026-10-24", "2026-11-08", "2026-11-15", "2026-12-25", "2026-12-30",
]);

function isTradingDay(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  if (HOLIDAYS.has(iso)) return false;
  const dow = new Date(`${iso}T12:00:00+05:45`).getUTCDay();
  if (iso >= "2026-04-06") return dow !== 6 && dow !== 0;
  return dow !== 6 && !(dow === 5 && !(iso >= "2022-05-01" && iso <= "2022-09-30"));
}

const iso = (d) => d.toISOString().slice(0, 10);
const addDays = (isoDate, n) => iso(new Date(new Date(`${isoDate}T00:00:00Z`).getTime() + n * 86400000));

async function main() {
  const q = await openStore();
  const today = process.env.AUDIT_TODAY || iso(new Date());
  const from = process.argv[2] || addDays(today, -90);
  const to = process.argv[3] || today;

  const bench = await q(
    `SELECT symbol, COUNT(*) bars, MIN(trade_date) first, MAX(trade_date) last
     FROM ohlcv_daily WHERE UPPER(symbol) LIKE '%NEPSE%' GROUP BY symbol ORDER BY symbol`,
  );
  console.log("\n== Benchmark rows (symbol contains NEPSE) ==");
  for (const r of bench) console.log(`${r.symbol.padEnd(28)} bars=${String(r.bars).padStart(5)}  ${r.first} .. ${r.last}`);

  const per = await q(
    `SELECT trade_date d, COUNT(*) symbols,
            SUM(CASE WHEN close > 0 THEN 1 ELSE 0 END) priced
     FROM ohlcv_daily WHERE trade_date >= ? AND trade_date <= ?
     GROUP BY trade_date ORDER BY trade_date ASC`,
    [from, to],
  );
  const byDate = new Map(per.map((r) => [String(r.d), r]));
  console.log(`\n== Per-session coverage ${from} .. ${to} ==`);
  const expected = [];
  for (let d = from; d <= to; d = addDays(d, 1)) if (isTradingDay(d)) expected.push(d);

  const missing = [];
  for (const d of expected) {
    const row = byDate.get(d);
    if (!row) {
      missing.push(d);
      console.log(`${d}  MISSING (no rows at all)`);
    } else {
      console.log(`${d}  symbols=${String(row.symbols).padStart(4)} priced=${String(row.priced).padStart(4)}`);
    }
  }
  const extra = per.map((r) => String(r.d)).filter((d) => !isTradingDay(d));
  if (extra.length) console.log(`\nNon-trading dates present in store: ${extra.join(", ")}`);

  console.log(`\n== Expected trading sessions: ${expected.length}, present: ${expected.length - missing.length}, missing: ${missing.length} ==`);
  console.log(missing.length ? `MISSING SESSIONS: ${missing.join(", ")}` : "No missing sessions in this window.");

  // A session can also be "thin": index present but most stocks absent.
  const thin = [];
  for (const d of expected) {
    const row = byDate.get(d);
    if (row && Number(row.symbols) > 0 && Number(row.symbols) < 100) thin.push(`${d} (${row.symbols})`);
  }
  console.log(thin.length ? `THIN SESSIONS (<100 symbols): ${thin.join(", ")}` : "No thin sessions.");
}

main().catch((e) => {
  console.error("audit failed:", e.message);
  process.exit(1);
});
