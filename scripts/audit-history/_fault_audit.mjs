import { createClient } from "@libsql/client";
import fs from "fs";
import path from "path";
const envPath = path.join(process.cwd(), ".env.local");
const env = Object.fromEntries(fs.readFileSync(envPath,"utf8").split(/\r?\n/).map(l=>l.split(/=(.*)/s)).filter(x=>x[0]).map(([k,v])=>[k.trim(),(v||"").trim()]));
const db = createClient({url: env.CHART_TURSO_DATABASE_URL, authToken: env.CHART_TURSO_AUTH_TOKEN});
async function rows(sql,args=[]){ return (await db.execute({sql,args})).rows; }
function dow(d){ return new Date(d+"T12:00:00Z").getUTCDay(); }
const TODAY = "2026-12-14"; // Monday, in-progress session (imported daily bars end 2026-12-11 Friday)
console.log("calendar check: 2026-12-12 dow", dow("2026-12-12"), "2026-12-13 dow", dow("2026-12-13"), "2026-12-14 dow", dow("2026-12-14"), "2026-12-11 dow", dow("2026-12-11"));

// 1. weekend bars inside ohlcv_daily (Sat=6, Sun=0 in JS terms; sqlite strftime %w: 0=Sun..6=Sat)
const wk = await rows(`SELECT COUNT(*) n, SUM(CASE WHEN strftime('%w',trade_date) IN ('0','6') THEN 1 ELSE 0 END) wknd,
  SUM(CASE WHEN close IS NULL OR close<=0 THEN 1 ELSE 0 END) badclose,
  SUM(CASE WHEN high<low THEN 1 ELSE 0 END) hl,
  SUM(CASE WHEN open IS NULL OR high IS NULL OR low IS NULL THEN 1 ELSE 0 END) nullohlc
  FROM ohlcv_daily`);
console.log("ohlcv_daily:", JSON.stringify(wk[0]));
const wkRows = await rows(`SELECT source, COUNT(*) n FROM ohlcv_daily WHERE strftime('%w',trade_date) IN ('0','6') GROUP BY source ORDER BY n DESC`);
console.log("weekend bars by source:", JSON.stringify(wkRows));
const wkEx = await rows(`SELECT symbol, trade_date, open, high, low, close, volume, source FROM ohlcv_daily WHERE strftime('%w',trade_date) IN ('0','6') ORDER BY trade_date DESC LIMIT 12`);
console.log("weekend examples:", JSON.stringify(wkEx));
const fut = await rows(`SELECT COUNT(*) n, MAX(trade_date) mx FROM ohlcv_daily WHERE trade_date > '2026-12-14'`);
console.log("future bars (>2026-12-14):", JSON.stringify(fut[0]));
const futEx = await rows(`SELECT symbol, trade_date, close, source FROM ohlcv_daily WHERE trade_date > '2026-12-14' ORDER BY trade_date DESC LIMIT 8`);
console.log("future examples:", JSON.stringify(futEx));
const st = await rows(`SELECT COUNT(*) n, SUM(CASE WHEN strftime('%w',tradeDate) IN ('0','6') THEN 1 ELSE 0 END) wknd FROM stock_daily_ohlcv`);
console.log("stock_daily_ohlcv:", JSON.stringify(st[0]));
// duplicates / identical repeated values (flatline spoof?) per symbol last 5?
const flat = await rows(`SELECT symbol, COUNT(*) n FROM ohlcv_daily WHERE open=high AND high=low AND low=close GROUP BY symbol ORDER BY n DESC LIMIT 10`);
console.log("open=high=low=close counts top:", JSON.stringify(flat));
const lastDates = await rows(`SELECT trade_date, COUNT(*) syms FROM ohlcv_daily GROUP BY trade_date ORDER BY trade_date DESC LIMIT 8`);
console.log("newest dates in ohlcv_daily:", JSON.stringify(lastDates));
const lastStock = await rows(`SELECT tradeDate, COUNT(*) syms FROM stock_daily_ohlcv GROUP BY tradeDate ORDER BY tradeDate DESC LIMIT 8`);
console.log("newest dates in stock_daily_ohlcv:", JSON.stringify(lastStock));
const sources = await rows(`SELECT source, COUNT(*) n, MIN(trade_date) mn, MAX(trade_date) mx FROM ohlcv_daily GROUP BY source ORDER BY n DESC`);
console.log("sources:", JSON.stringify(sources));
