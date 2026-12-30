import { createClient } from "@libsql/client";
import { readFileSync } from "node:fs";

const env = readFileSync(".env.local", "utf8");
for (const line of env.split(/\n/)) { const m = line.match(/^([A-Z_]+)=(.*)$/); if (m) process.env[m[1]] = m[2].replace(/^"|"$/g, ""); }

const db = createClient({ url: process.env.CHART_TURSO_DATABASE_URL, authToken: process.env.CHART_TURSO_AUTH_TOKEN });

// Get all symbols (stocks + indices)
const symRes = await db.execute({ sql: "SELECT symbol, kind FROM symbols WHERE listed IN (1,TRUE) ORDER BY symbol", args: [] });
const allSyms = symRes.rows.map(r => ({ symbol: r.symbol, kind: r.kind }));
const indices = allSyms.filter(s => s.kind === "index" || s.kind === "sector_index");
const stocks = allSyms.filter(s => s.kind === "stock");
console.log("Universe: stocks=" + stocks.length + " indices=" + indices.length + " total=" + allSyms.length);

const RESOLUTIONS = ["1", "5", "15", "30", "60", "1D"];
const results = { totalSymbols: allSyms.length, tested: 0, apiOk: 0, apiNoData: 0, apiError: 0, ohlcvInvalid: 0, dupTimestamps: 0, outOfOrder: 0, partialIntraday: 0 };
const failures = [];

function validOHLC(o, h, l, c) {
  return o > 0 && h > 0 && l > 0 && c > 0 && h >= Math.max(o, c) && l <= Math.min(o, c) && h >= l;
}

let count = 0;
for (const { symbol } of allSyms) {
  for (const res of RESOLUTIONS) {
    results.tested++;
    const url = `http://localhost:3000/api/chart/udf/history?symbol=${encodeURIComponent(symbol)}&resolution=${res}&countback=5`;
    let d;
    try {
      const r = await fetch(url);
      d = await r.json();
    } catch (e) {
      results.apiError++;
      failures.push({ symbol, res, reason: "fetch error: " + e.message });
      continue;
    }
    if (d.s === "no_data" || !d.t || d.t.length === 0) {
      results.apiNoData++;
      continue;
    }
    if (d.s !== "ok") {
      results.apiError++;
      failures.push({ symbol, res, reason: "s=" + d.s + " " + (d.errmsg || "") });
      continue;
    }
    results.apiOk++;
    // Validate OHLCV
    for (let i = 0; i < d.t.length; i++) {
      if (!validOHLC(d.o[i], d.h[i], d.l[i], d.c[i])) {
        results.ohlcvInvalid++;
        if (failures.length < 50) failures.push({ symbol, res, reason: "invalid OHLC at bar " + i });
        break;
      }
    }
    // Duplicate timestamps
    const ts = d.t;
    const uniq = new Set(ts);
    if (uniq.size !== ts.length) {
      results.dupTimestamps++;
      if (failures.length < 50) failures.push({ symbol, res, reason: "duplicate timestamps" });
    }
    // Chronological order
    for (let i = 1; i < ts.length; i++) {
      if (ts[i] <= ts[i - 1]) {
        results.outOfOrder++;
        if (failures.length < 50) failures.push({ symbol, res, reason: "out of order at bar " + i });
        break;
      }
    }
    // Partial intraday (less than expected minutes for 1m on a trading day) - only flag, not fail
    if (res === "1" && ts.length > 0 && ts.length < 60) {
      results.partialIntraday++;
    }
  }
  count++;
  if (count % 50 === 0) console.log("Progress: " + count + "/" + allSyms.length);
}

console.log("\n=== RESULTS ===");
console.log(JSON.stringify(results, null, 2));
console.log("Failures:", failures.length);
if (failures.length > 0) {
  console.log("First 20 failures:");
  for (const f of failures.slice(0, 20)) console.log(JSON.stringify(f));
}

// Stored-data consistency: compare one stock's API last bar vs DB
const checkSym = "NABIL";
const apiRes = await fetch(`http://localhost:3000/api/chart/udf/history?symbol=${checkSym}&resolution=1D&countback=1`);
const apiData = await apiRes.json();
const dbRow = await db.execute({ sql: "SELECT trade_date, open, high, low, close FROM ohlcv_daily WHERE symbol=? ORDER BY trade_date DESC LIMIT 1", args: [checkSym] });
console.log("\nConsistency check (NABIL):");
console.log("API last bar:", apiData.t?.[0], apiData.o?.[0], apiData.h?.[0], apiData.l?.[0], apiData.c?.[0]);
console.log("DB last row:", dbRow.rows[0]);

await db.close();
