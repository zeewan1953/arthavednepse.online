#!/usr/bin/env node
/**
 * Report how many stored daily bars each chart symbol has.
 *
 * Usage: node scripts/chart-coverage.mjs [--empty]
 */
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@libsql/client";

const file = path.join(process.cwd(), ".env.local");
if (fs.existsSync(file)) {
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    const k = line.slice(0, i).trim();
    if (!(k in process.env)) process.env[k] = line.slice(i + 1).trim().replace(/^["']|["']$/g, "");
  }
}

const client = createClient({
  url: process.env.CHART_TURSO_DATABASE_URL || `file:${path.join(process.cwd(), "data", "chart.db")}`,
  authToken: process.env.CHART_TURSO_AUTH_TOKEN,
});

const rows = (
  await client.execute(
    `SELECT s.symbol, s.kind, COUNT(o.trade_date) AS n, MIN(o.trade_date) AS first, MAX(o.trade_date) AS last
     FROM symbols s LEFT JOIN ohlcv_daily o ON o.symbol = s.symbol
     GROUP BY s.symbol, s.kind`,
  )
).rows;

const buckets = { "0 bars": [], "1-10": [], "11-100": [], "101-1000": [], "1000+": [] };
for (const r of rows) {
  const n = Number(r.n ?? 0);
  const key = n === 0 ? "0 bars" : n <= 10 ? "1-10" : n <= 100 ? "11-100" : n <= 1000 ? "101-1000" : "1000+";
  buckets[key].push(`${r.symbol}(${r.kind},${n})`);
}

console.log(`symbols: ${rows.length}`);
for (const [key, list] of Object.entries(buckets)) {
  console.log(`${key}: ${list.length}`);
  if (key === "0 bars" || key === "1-10" || process.argv.includes("--empty")) {
    console.log(`  ${list.slice(0, 60).join(", ")}${list.length > 60 ? ", …" : ""}`);
  }
}

// A symbol whose newest bar is old also looks empty on the chart's default view.
const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kathmandu" });
const stale = rows
  .filter((r) => Number(r.n ?? 0) > 0 && String(r.last) < "2026-12-01")
  .sort((a, b) => String(a.last).localeCompare(String(b.last)));
console.log(`\nstale (newest bar before 2026-12-01): ${stale.length}`);
for (const s of stale.slice(0, 40)) console.log(`  ${s.symbol} ${s.kind} n=${s.n} last=${s.last}`);
console.log(`report day: ${today}`);
