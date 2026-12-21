import { createClient } from "@libsql/client";
import fs from "fs";
const env = Object.fromEntries(fs.readFileSync("./.env.local","utf8").split(/\r?\n/).map(l=>l.split(/=(.*)/s)).filter(x=>x[0]).map(([k,v])=>[k.trim(),(v||"").trim()]));
const db = createClient({url: env.CHART_TURSO_DATABASE_URL, authToken: env.CHART_TURSO_AUTH_TOKEN});
async function rows(sql,args=[]){ return (await db.execute({sql,args})).rows; }
const per = await rows(`SELECT symbol, COUNT(*) n, MIN(trade_date) mn, MAX(trade_date) mx FROM ohlcv_daily GROUP BY symbol ORDER BY symbol`);
const syms = await rows(`SELECT symbol, kind, listed, first_trade FROM symbols ORDER BY symbol`);
const smap = Object.fromEntries(syms.map(s=>[s.symbol,s]));
const listedStocks = syms.filter(s=>s.kind==='stock' && s.listed==1);
console.log(`ohlcv_daily symbols=${per.length} rows=${per.reduce((a,r)=>a+Number(r.n),0)}`);
console.log(`listed stocks in symbols=${listedStocks.length} stocks_kind=${syms.filter(s=>s.kind==='stock').length}`);
function spanY(r){ return (new Date(r.mx)-new Date(r.mn))/31557600000; }
const buckets={none:0,lt1y:0,y1_3:0,y3_5:0,y5_7:0,gt7:0};
const short=[];
for(const s of listedStocks){
  const r=per.find(p=>p.symbol===s.symbol);
  if(!r){buckets.none++; short.push(`${s.symbol}: NONE first_trade=${s.first_trade}`); continue;}
  const y=spanY(r);
  if(y<1)buckets.lt1y++; else if(y<3)buckets.y1_3++; else if(y<5)buckets.y3_5++; else if(y<7)buckets.y5_7++; else buckets.gt7++;
  if(y<5) short.push(`${s.symbol}: ${r.n} [${r.mn}..${r.mx}] first_trade=${s.first_trade}`);
}
console.log("listed stock buckets",buckets);
console.log(`short listed stocks (<5y or none): ${short.length}`);
console.log(short.slice(0,120).join("\n"));
const perStock = await rows(`SELECT symbol, COUNT(*) n, MIN(tradeDate) mn, MAX(tradeDate) mx FROM stock_daily_ohlcv GROUP BY symbol`);
console.log(`\nstock_daily_ohlcv symbols=${perStock.length} rows=${perStock.reduce((a,r)=>a+Number(r.n),0)}`);
const s2 = await rows(`SELECT symbol, COUNT(*) n, MIN(trade_date) mn, MAX(trade_date) mx FROM ohlcv_daily WHERE symbol IN ('SCB','NICA','UPPER','NIFRA','SHL','SANIMA','NABIL','ADBL','HDL') GROUP BY symbol ORDER BY symbol`);
for(const r of s2) console.log(r.symbol, r.n, r.mn, r.mx);
// symbols with rows but not in per?
const extra = per.filter(p=>!smap[p.symbol]);
console.log(`\nohlcv symbols not in symbols table: ${extra.length} ${extra.slice(0,10).map(r=>r.symbol).join(",")}`);
// first_trade filled?
const ft = await rows(`SELECT COUNT(*) n, SUM(CASE WHEN first_trade IS NOT NULL THEN 1 ELSE 0 END) has FROM symbols WHERE kind='stock'`);
console.log("stock first_trade:", JSON.stringify(ft[0]));
fs.writeFileSync("./scripts/_short_list.txt", short.join("\n"));
