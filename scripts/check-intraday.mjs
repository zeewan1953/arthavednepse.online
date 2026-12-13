import { createRequire } from "node:module";
import { existsSync } from "node:fs";
const require = createRequire(import.meta.url);
let db;
try { db = require("better-sqlite3"); }
catch { try { db = require("node:sqlite"); } catch { db = null; } }
function open(path) {
  if (!existsSync(path)) return null;
  if (db && db.name && String(db.name).includes("better")) return new db(path, { readonly: true });
  const { DatabaseSync } = require("node:sqlite");
  return new DatabaseSync(path, { readOnly: true });
}
function q(conn, sql) {
  if (!conn) return null;
  try {
    if (typeof conn.prepare === "function") return conn.prepare(sql).all?.() ?? conn.prepare(sql).get();
    return null;
  } catch (e) { return String(e); }
}
const d = open("data/darisir.db");
console.log("intraday total:", JSON.stringify(q(d, "SELECT COUNT(*) n, COUNT(DISTINCT symbol) sym, MIN(date(ts,'unixepoch')) mn, MAX(date(ts,'unixepoch')) mx FROM intraday_candles")));
console.log("by date:", JSON.stringify(q(d, "SELECT date(ts,'unixepoch') dt, COUNT(*) n, COUNT(DISTINCT symbol) sym FROM intraday_candles GROUP BY dt ORDER BY dt DESC LIMIT 20")));
console.log("NEPSE index rows:", JSON.stringify(q(d, "SELECT COUNT(*) n, MIN(date(ts,'unixepoch')) mn, MAX(date(ts,'unixepoch')) mx FROM intraday_candles WHERE symbol LIKE '%NEPSE%'")));
console.log("sample symbols:", JSON.stringify(q(d, "SELECT DISTINCT symbol FROM intraday_candles LIMIT 10")));
const c = open("data/chart.db");
console.log("daily:", JSON.stringify(q(c, "SELECT COUNT(*) n, COUNT(DISTINCT symbol) sym, MIN(date) mn, MAX(date) mx FROM ohlcv_daily")));
console.log("daily NEPSE idx:", JSON.stringify(q(c, "SELECT COUNT(*) n, MIN(date) mn, MAX(date) mx FROM ohlcv_daily WHERE symbol LIKE '%NEPSE%'")));

// Probe ShareHub daily-graph company for an old date: does it support from/to?
const H = { "User-Agent": "Mozilla/5.0", Accept: "application/json" };
async function probe(url) {
  try {
    const r = await fetch(url, { headers: H });
    const t = await r.text();
    let j = null; try { j = JSON.parse(t); } catch {}
    const arr = Array.isArray(j) ? j : (j?.data ?? j?.content ?? []);
    const times = arr.map((x) => x.time ?? x.date).filter(Boolean);
    return { url, status: r.status, n: arr.length, first: times[0], last: times[times.length - 1] };
  } catch (e) { return { url, err: String(e) }; }
}
for (const u of [
  "https://sharehubnepal.com/live/api/v1/daily-graph/company/NABIL",
  "https://sharehubnepal.com/live/api/v1/daily-graph/index/candle/NEPSE",
]) {
  console.log(JSON.stringify(await probe(u)));
}
