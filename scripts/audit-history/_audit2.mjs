import { createClient } from "@libsql/client";
import fs from "fs";
const env = Object.fromEntries(fs.readFileSync("Action_Nepse_Backup/.env.local","utf8").split(/\r?\n/).map(l=>l.split(/=(.*)/s)).filter(x=>x[0]).map(([k,v])=>[k.trim(),(v||"").trim()]));
async function rows(url, tok, sql, args=[]) { const c = createClient({url, authToken: tok}); return (await c.execute({sql, args})).rows; }
const chart = [env.CHART_TURSO_DATABASE_URL, env.CHART_TURSO_AUTH_TOKEN];
const app = [env.TURSO_DATABASE_URL, env.TURSO_AUTH_TOKEN];
console.log("same DB?", chart[0]===app[0]);

for (const [label, [u,t]] of [["CHART_TURSO", chart], ["APP_TURSO", app]]) {
  const sch = await rows(u,t,`SELECT sql FROM sqlite_master WHERE type='table' AND name IN ('stock_daily_ohlcv','ohlcv_daily','symbols','stocks')`);
  for (const r of sch) console.log("\n===", label, String(r.sql).slice(0,900));
}

async function audit(label, [u,t], table, dateCol) {
  console.log("\n#####", label, table);
  try {
    const tot = await rows(u,t,`SELECT COUNT(*) n, COUNT(DISTINCT symbol) ns, MIN(${dateCol}) mn, MAX(${dateCol}) mx FROM ${table}`);
    console.log(" total:", JSON.stringify(tot[0]));
    const byYear = await rows(u,t,`SELECT substr(${dateCol},1,4) y, COUNT(*) n, COUNT(DISTINCT symbol) ns FROM ${table} GROUP BY y ORDER BY y`);
    console.log(" byYear:", byYear.map(r=>`${r.y}:${r.n}/${r.ns}sym`).join(" "));
    const per = await rows(u,t,`SELECT symbol, COUNT(*) n, MIN(${dateCol}) mn, MAX(${dateCol}) mx FROM ${table} GROUP BY symbol ORDER BY n ASC`);
    const short = per.filter(r=>Number(r.n)<250);
    console.log(` symbols=${per.length} under250rows=${short.length}`);
    console.log(" shortest10:", per.slice(0,10).map(r=>`${r.symbol}=${r.n}[${r.mn}..${r.mx}]`).join(", "));
    console.log(" longest5:", per.slice(-5).map(r=>`${r.symbol}=${r.n}[${r.mn}..${r.mx}]`).join(", "));
    const buckets = {lt1y:0, y1_3:0, y3_5:0, y5_7:0, gt7:0};
    for (const r of per) {
      const yrs = (new Date(r.mx)-new Date(r.mn))/31557600000;
      if (yrs<1) buckets.lt1y++; else if (yrs<3) buckets.y1_3++; else if (yrs<5) buckets.y3_5++; else if (yrs<7) buckets.y5_7++; else buckets.gt7++;
    }
    console.log(" span buckets:", JSON.stringify(buckets));
    const samp = ["NABIL","ADBL","SCB","NICA","HDL","UPPER","NIFRA","HIDCL","SHL","SANIMA"];
    const smap = Object.fromEntries(per.map(r=>[r.symbol, r]));
    console.log(" sample:", samp.map(s=> smap[s]? `${s}=${smap[s].n}[${smap[s].mn}..${smap[s].mx}]` : `${s}=MISSING`).join(", "));
  } catch(e){ console.log(" ERR", String(e).slice(0,300)); }
}
await audit("CHART_TURSO", chart, "stock_daily_ohlcv", "tradeDate");
await audit("CHART_TURSO", chart, "ohlcv_daily", "trade_date");
await audit("APP_TURSO", app, "stock_daily_ohlcv", "tradeDate");
