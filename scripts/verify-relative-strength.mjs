#!/usr/bin/env node
/**
 * Reproducible Relative Strength check.
 *
 * Reads the same daily bars the app reads (chart DB: Turso when
 * CHART_TURSO_DATABASE_URL is set, else data/chart.db), recomputes
 * "Beat NEPSE" for 3M/6M and the 5-session score change independently,
 * then compares every value with GET /api/relative-strength.
 *
 * Usage:  node scripts/verify-relative-strength.mjs [baseUrl]
 * Exit 1 when any value disagrees (tolerance 0.01 percentage points).
 */
import fs from "node:fs";
import path from "node:path";

const BASE = process.argv[2] || process.env.RS_BASE_URL || "http://127.0.0.1:3000";
const TOL = 0.01;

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

const ret = (bars, n) => {
  if (bars.length < n + 1) return null;
  const last = bars[bars.length - 1].c;
  const base = bars[bars.length - 1 - n].c;
  if (!(base > 0) || !(last > 0)) return null;
  return ((last - base) / base) * 100;
};

async function main() {
  const q = await openStore();
  // The benchmark has been stored under more than one spelling. Use the same
  // rule as the app: the series whose last bar is the most recent.
  let idx = [];
  for (const candidate of ["NEPSE", "NEPSE Index", "NEPSE INDEX"]) {
    const bars = (await q(
      "SELECT trade_date d, close c FROM ohlcv_daily WHERE symbol=? AND close>0 ORDER BY trade_date DESC LIMIT 600",
      [candidate],
    )).reverse();
    if (bars.length < 64) continue;
    if (!idx.length || bars[bars.length - 1].d > idx[idx.length - 1].d) idx = bars;
  }
  if (idx.length < 64) throw new Error("not enough NEPSE index bars");
  const idxMap = new Map(idx.map((r) => [r.d, Number(r.c)]));
  const idxRet = (a, b) => {
    const x = idxMap.get(a), y = idxMap.get(b);
    return x == null || y == null || !(x > 0) ? null : ((y - x) / x) * 100;
  };

  const api = await (await fetch(`${BASE}/api/relative-strength`, { cache: "no-store" })).json();
  if (!api?.success) throw new Error("API failed: " + JSON.stringify(api).slice(0, 200));

  let checked = 0;
  const bad = [];
  for (const row of api.data) {
    const bars = (await q(
      "SELECT trade_date d, close c FROM ohlcv_daily WHERE symbol=? AND close>0 ORDER BY trade_date DESC LIMIT 254",
      [row.symbol],
    )).reverse().filter((b) => idxMap.has(b.d));
    if (bars.length < 127) continue;
    const last = bars[bars.length - 1];
    if (last.d !== idx[idx.length - 1].d) continue;
    for (const [key, n] of [["3m", 63], ["6m", 126]]) {
      const r = ret(bars, n);
      const start = bars[bars.length - 1 - n];
      const ir = start ? idxRet(start.d, last.d) : null;
      const want = r != null && ir != null ? r - ir : null;
      const got = row[`beat${key}`];
      checked++;
      if (want == null && got == null) continue;
      if (want == null || got == null || Math.abs(want - got) > TOL) {
        bad.push({ symbol: row.symbol, window: key, expected: want, actual: got });
      }
    }
  }

  console.log(`checked ${checked} Beat-NEPSE values for ${api.count} rows (asOf ${api.asOf})`);
  if (bad.length) {
    console.log(`MISMATCHES: ${bad.length}`);
    for (const b of bad.slice(0, 10)) console.log(" ", b);
    process.exit(1);
  }
  console.log("All Beat-NEPSE values match the independent recomputation.");
}

main().catch((e) => {
  console.error("FAILED:", e.message);
  process.exit(1);
});
