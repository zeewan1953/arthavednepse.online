import { readFileSync } from "node:fs";
import { createClient } from "@libsql/client";
const env={};for(const l of readFileSync(new URL("../.env.local",import.meta.url),"utf8").split(/\r?\n/)){const m=l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);if(m)env[m[1]]=m[2].replace(/^["']|["']$/g,"");}
console.log("main:", !!env.TURSO_DATABASE_URL, "chart:", !!env.CHART_TURSO_DATABASE_URL);
for (const [name, url, tok] of [["main",env.TURSO_DATABASE_URL,env.TURSO_AUTH_TOKEN],["chart",env.CHART_TURSO_DATABASE_URL,env.CHART_TURSO_AUTH_TOKEN]]) {
  if(!url) continue;
  const db=createClient({url,authToken:tok});
  const r=await db.execute("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_stock_daily_symbol_date'").catch(e=>({rows:[],err:e.message}));
  const p=await db.execute({sql:"EXPLAIN QUERY PLAN SELECT symbol, tradeDate, close FROM stock_daily_ohlcv WHERE symbol = ? ORDER BY tradeDate DESC LIMIT 2",args:["NABIL"]}).catch(e=>({rows:[],err:e.message}));
  console.log(name, "index:", r.rows.length, p.rows.map(x=>x.detail).join(" | "), p.err||"");
}
