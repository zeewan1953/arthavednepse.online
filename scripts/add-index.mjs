import { readFileSync } from "node:fs";
import { createClient } from "@libsql/client";
const env={};for(const l of readFileSync(new URL("../.env.local",import.meta.url),"utf8").split(/\r?\n/)){const m=l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);if(m)env[m[1]]=m[2].replace(/^["']|["']$/g,"");}
const db=createClient({url:env.TURSO_DATABASE_URL,authToken:env.TURSO_AUTH_TOKEN});
const t0=Date.now();
await db.execute("CREATE INDEX IF NOT EXISTS idx_stock_daily_symbol_date ON stock_daily_ohlcv(symbol, tradeDate)");
console.log("index ready in", Date.now()-t0, "ms");
const p=await db.execute({sql:"EXPLAIN QUERY PLAN SELECT symbol, tradeDate, close FROM stock_daily_ohlcv WHERE symbol = ? ORDER BY tradeDate DESC LIMIT 2",args:["NABIL"]});
for(const r of p.rows) console.log("  "+r.detail);
