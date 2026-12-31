#!/usr/bin/env node
/**
 * Diagnostic: print yearly candle counts for chart data (DB vs UDF API).
 *
 * Usage:
 *   node scripts/diagnose-chart-data.mjs
 *   node scripts/diagnose-chart-data.mjs --symbols=NEPSE INDEX,NABIL,STC
 *   node scripts/diagnose-chart-data.mjs --api=http://localhost:53340
 */
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@libsql/client";

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, "").split("=");
    return [k, v ?? "1"];
  }),
);
const SYMBOLS = (args.symbols ?? "NEPSE INDEX,NABIL,STC")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);
const API = args.api ?? "http://localhost:53340";

function loadEnv() {
  const file = path.join(process.cwd(), ".env.local");
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    const k = line.slice(0, i).trim();
    const v = line.slice(i + 1).trim().replace(/^["']|["']$/g, "");
    if (!(k in process.env)) process.env[k] = v;
  }
}
loadEnv();

const client = process.env.CHART_TURSO_DATABASE_URL
  ? createClient({ url: process.env.CHART_TURSO_DATABASE_URL, authToken: process.env.CHART_TURSO_AUTH_TOKEN })
  : createClient({ url: `file:${path.join(process.cwd(), "data", "chart.db")}` });

async function dbYearly(symbol) {
  const rows = await client.execute({
    sql: `SELECT substr(trade_date,1,4) AS yr, COUNT(*) AS n, MIN(trade_date) AS mn, MAX(trade_date) AS mx
           FROM ohlcv_daily WHERE symbol = ? AND (status IS NULL OR status <> 'quarantined')
           GROUP BY yr ORDER BY yr`,
    args: [symbol],
  });
  return rows.rows.map((r) => ({ yr: String(r.yr), n: Number(r.n), min: String(r.mn), max: String(r.mx) }));
}

async function apiYearly(symbol) {
  const url = `${API}/api/chart/udf/history?symbol=${encodeURIComponent(symbol)}&resolution=1D&countback=0`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const j = await res.json();
  const t = Array.isArray(j.t) ? j.t : [];
  const byYear = new Map();
  for (const ts of t) {
    const y = new Date(ts * 1000).toISOString().slice(0, 4);
    if (!byYear.has(y)) byYear.set(y, { n: 0, min: ts, max: ts });
    const e = byYear.get(y);
    e.n++;
    if (ts < e.min) e.min = ts;
    if (ts > e.max) e.max = ts;
  }
  return [...byYear.entries()]
    .sort()
    .map(([yr, e]) => ({
      yr,
      n: e.n,
      min: new Date(e.min * 1000).toISOString().slice(0, 10),
      max: new Date(e.max * 1000).toISOString().slice(0, 10),
    }));
}

for (const sym of SYMBOLS) {
  console.log(`\n=== ${sym} ===`);
  const db = await dbYearly(sym);
  let api = [];
  try {
    api = await apiYearly(sym);
  } catch (e) {
    console.log("API error:", e.message);
  }
  const apiMap = new Map(api.map((r) => [r.yr, r]));
  console.log("year | DB count (min..max) | API count (min..max)");
  const years = new Set([...db.map((r) => r.yr), ...api.map((r) => r.yr)]);
  for (const y of [...years].sort()) {
    const d = db.find((r) => r.yr === y);
    const a = apiMap.get(y);
    const dbStr = d ? `${d.n} (${d.min}..${d.max})` : "0";
    const apiStr = a ? `${a.n} (${a.min}..${a.max})` : "0";
    const flag = !d || !a || d.n !== a.n ? "  <-- MISMATCH" : "";
    console.log(`${y} | ${dbStr} | ${apiStr}${flag}`);
  }
}
