import { createClient } from "@libsql/client";
import fs from "fs";
const env = Object.fromEntries(fs.readFileSync("Action_Nepse_Backup/.env.local","utf8").split(/\r?\n/).map(l=>l.split(/=(.*)/s)).filter(x=>x[0]).map(([k,v])=>[k.trim(),(v||"").trim()]));
async function rows(url, tok, sql, args=[]) { const c = createClient({url, authToken: tok}); return (await c.execute({sql, args})).rows; }

// local historical_market.db
const histSch = await rows("file:Action_Nepse_Backup/data/historical_market.db", undefined, `SELECT sql FROM sqlite_master WHERE type='table' AND name='historical_ohlcv'`);
console.log("=== historical_ohlcv schema\n", String(histSch[0]?.sql||"").slice(0,1200));
const htot = await rows("file:Action_Nepse_Backup/data/historical_market.db", undefined, `SELECT COUNT(*) n, COUNT(DISTINCT symbol) ns, MIN(date) mn, MAX(date) mx FROM historical_ohlcv`);
console.log("historical total:", JSON.stringify(htot[0]));
const hper = await rows("file:Action_Nepse_Backup/data/historical_market.db", undefined, `SELECT symbol, COUNT(*) n, MIN(date) mn, MAX(date) mx FROM historical_ohlcv GROUP BY symbol ORDER BY n ASC`);
console.log(`historical symbols=${hper.length} under250=${hper.filter(r=>Number(r.n)<250).length}`);
console.log(" shortest:", hper.slice(0,8).map(r=>`${r.symbol}=${r.n}[${r.mn}..${r.mx}]`).join(", "));
console.log(" longest:", hper.slice(-5).map(r=>`${r.symbol}=${r.n}[${r.mn}..${r.mx}]`).join(", "));
const hmap = Object.fromEntries(hper.map(r=>[r.symbol,r]));
console.log(" sample hist:", ["NABIL","SCB","NICA","UPPER","NIFRA","HDL","SHL","SANIMA"].map(s=> hmap[s]?`${s}=${hmap[s].n}[${hmap[s].mn}..${hmap[s].mx}]`:`${s}=MISSING`).join(", "));

// symbols table in Turso: listing / first_trade info
const sym = await rows(env.CHART_TURSO_DATABASE_URL, env.CHART_TURSO_AUTH_TOKEN, `SELECT symbol, kind, listed, first_trade, last_seen, provider_id FROM symbols ORDER BY symbol LIMIT 5`);
console.log("\nsymbols sample:", JSON.stringify(sym));
const symCnt = await rows(env.CHART_TURSO_DATABASE_URL, env.CHART_TURSO_AUTH_TOKEN, `SELECT kind, COUNT(*) n, SUM(CASE WHEN first_trade IS NOT NULL THEN 1 ELSE 0 END) has_ft, SUM(CASE WHEN provider_id IS NOT NULL THEN 1 ELSE 0 END) has_pid FROM symbols GROUP BY kind`);
console.log("symbols by kind:", JSON.stringify(symCnt));

// ohlcv_daily: which symbols only have 2025+ (the 1-year group), and their first_trade
const short = await rows(env.CHART_TURSO_DATABASE_URL, env.CHART_TURSO_AUTH_TOKEN,
 `SELECT d.symbol, COUNT(*) n, MIN(d.trade_date) mn, MAX(d.trade_date) mx, s.first_trade, s.kind, s.listed
  FROM ohlcv_daily d LEFT JOIN symbols s ON s.symbol=d.symbol
  GROUP BY d.symbol HAVING MIN(d.trade_date) >= '2025-12-01' ORDER BY d.symbol LIMIT 40`);
console.log("\n2025-12+ starters (first 40):", short.length);
for (const r of short.slice(0,25)) console.log(` ${r.symbol} n=${r.n} [${r.mn}..${r.mx}] first_trade=${r.first_trade} kind=${r.kind} listed=${r.listed}`);

// overlap check: symbols in historical but short in ohlcv_daily
const ohlc = await rows(env.CHART_TURSO_DATABASE_URL, env.CHART_TURSO_AUTH_TOKEN, `SELECT symbol, COUNT(*) n, MIN(trade_date) mn FROM ohlcv_daily GROUP BY symbol`);
const omap = Object.fromEntries(ohlc.map(r=>[r.symbol,r]));
let gain = 0, examples=[];
for (const r of hper) {
  const o = omap[r.symbol];
  if (!o) continue;
  const yrsO = (new Date(o.mx??"2026-12-11") - new Date(o.mn))/31557600000;
  const yrsH = (new Date(r.mx) - new Date(r.mn))/31557600000;
  if (yrsH > yrsO + 1) { gain++; if (examples.length<15) examples.push(`${r.symbol}: chart ${o.n}fr${o.mn} hist ${r.n}fr${r.mn}`); }
}
console.log(`\nsymbols where historical is 1yr+ deeper than chart ohlcv_daily: ${gain}`);
console.log(examples.join("\n"));
