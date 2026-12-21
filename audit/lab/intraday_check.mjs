// Read-only 1m/1h data quality check. Run: node audit/lab/intraday_check.mjs
import { createClient } from "@libsql/client";
import path from "node:path";
import fs from "node:fs";

const ROOT = path.resolve(".");
const db = createClient({ url: `file:${path.join(ROOT, "data", "darisir.db").replace(/\\/g, "/")}` });
const one = async (sql, args = []) => (await db.execute({ sql, args })).rows[0] ?? {};
const out = { generatedAt: new Date().toISOString() };

out.tsType = String((await one("SELECT typeof(ts) t FROM intraday_candles LIMIT 1")).t);
const mm = await one("SELECT MIN(ts) a, MAX(ts) b FROM intraday_candles");
out.minTs = Number(mm.a); out.maxTs = Number(mm.b);
out.minUtc = new Date(Number(mm.a) * 1000).toISOString();
out.maxUtc = new Date(Number(mm.b) * 1000).toISOString();
out.days = Number((await one("SELECT COUNT(DISTINCT date(ts,'unixepoch')) n FROM intraday_candles")).n);
out.rows = Number((await one("SELECT COUNT(*) n FROM intraday_candles")).n);
out.symbols = Number((await one("SELECT COUNT(DISTINCT symbol) n FROM intraday_candles")).n);
out.dupSymbolTs = Number((await one("SELECT COUNT(*) n FROM (SELECT symbol, ts, COUNT(*) c FROM intraday_candles GROUP BY symbol, ts HAVING c > 1)")).n);
out.bad = await one(`SELECT
  SUM(CASE WHEN high < low THEN 1 ELSE 0 END) highLtLow,
  SUM(CASE WHEN close <= 0 OR open <= 0 OR low <= 0 OR high <= 0 THEN 1 ELSE 0 END) nonPositive,
  SUM(CASE WHEN volume < 0 THEN 1 ELSE 0 END) negVolume,
  SUM(CASE WHEN high < open OR high < close OR low > open OR low > close THEN 1 ELSE 0 END) ohlcBreak
FROM intraday_candles`);
out.perDay = (await db.execute(`SELECT date(ts,'unixepoch') d, COUNT(*) n, COUNT(DISTINCT symbol) s FROM intraday_candles GROUP BY d ORDER BY d`)).rows;
out.symbolCounts = (await db.execute(`SELECT n, COUNT(*) c FROM (SELECT symbol, COUNT(*) n FROM intraday_candles GROUP BY symbol) GROUP BY n ORDER BY n DESC LIMIT 12`)).rows;
out.daysPerSymbol = (await db.execute(`SELECT d, COUNT(*) c FROM (SELECT symbol, COUNT(DISTINCT date(ts,'unixepoch')) d FROM intraday_candles GROUP BY symbol) GROUP BY d ORDER BY d DESC LIMIT 12`)).rows;

// interval check (epoch seconds)
const sym = String((await one("SELECT symbol FROM intraday_candles GROUP BY symbol ORDER BY COUNT(*) DESC LIMIT 1")).symbol);
const day = String((await one("SELECT date(ts,'unixepoch') d FROM intraday_candles WHERE symbol=? GROUP BY d ORDER BY COUNT(*) DESC LIMIT 1", [sym])).d);
const bars = (await db.execute({ sql: "SELECT ts FROM intraday_candles WHERE symbol=? AND date(ts,'unixepoch')=? ORDER BY ts", args: [sym, day] })).rows;
const diffs = [];
for (let i = 1; i < bars.length; i++) diffs.push((Number(bars[i].ts) - Number(bars[i - 1].ts)) / 60);
diffs.sort((x, y) => x - y);
out.intervalSample = { symbol: sym, day, bars: bars.length, minDiffMin: diffs[0], medianDiffMin: diffs[Math.floor(diffs.length / 2)], maxDiffMin: diffs[diffs.length - 1] };

// 1h resample feasibility: unique NPT hour buckets per symbol
const hours = (await db.execute(`SELECT symbol, COUNT(DISTINCT date(ts,'unixepoch') || '-' || strftime('%H', ts, 'unixepoch', '+5 hours', '+45 minutes')) h
  FROM intraday_candles GROUP BY symbol`)).rows.map((r) => Number(r.h));
hours.sort((a, b) => a - b);
out.hourBuckets = { symbols: hours.length, median: hours[Math.floor(hours.length / 2)], p10: hours[Math.floor(hours.length * 0.1)], max: hours[hours.length - 1] };

fs.writeFileSync(path.join(ROOT, "audit/lab/intraday_check.json"), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2).slice(0, 7000));
await db.close();
