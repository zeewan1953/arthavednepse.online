import { createClient } from "@libsql/client";
import fs from "fs";
const env = Object.fromEntries(fs.readFileSync("Action_Nepse_Backup/.env.local","utf8").split(/\r?\n/).map(l=>l.split(/=(.*)/s)).filter(x=>x[0]).map(([k,v])=>[k.trim(),(v||"").trim()]));
async function q(url, tok, sql, args=[]) {
  const c = createClient({url, authToken: tok});
  const r = await c.execute({sql, args});
  return r.rows;
}
const chartUrl = env.CHART_TURSO_DATABASE_URL, chartTok = env.CHART_TURSO_AUTH_TOKEN;
const appUrl = env.TURSO_DATABASE_URL, appTok = env.TURSO_AUTH_TOKEN;
console.log("chart turso:", chartUrl?.slice(0,40));
console.log("app turso:", appUrl?.slice(0,40));

for (const [name, base] of [["chart.db local", "file:Action_Nepse_Backup/data/chart.db"], ["historical local", "file:Action_Nepse_Backup/data/historical_market.db"]]) {
  try {
    const rows = await q(base, undefined, `SELECT name FROM sqlite_master WHERE type='table' ORDER BY name`);
    console.log("\n==", name, rows.map(r=>r.name).join(", "));
  } catch(e){ console.log(name, "ERR", String(e).slice(0,200)); }
}

// chart turso tables
try {
  const rows = await q(chartUrl, chartTok, `SELECT name, sql FROM sqlite_master WHERE type='table' ORDER BY name`);
  console.log("\n== CHART TURSO tables:", rows.map(r=>r.name).join(", "));
  for (const t of rows) console.log(" --", t.name, ":", String(t.sql||"").slice(0,400));
} catch(e){ console.log("chart turso ERR", String(e).slice(0,300)); }

// app turso tables relevant
try {
  const rows = await q(appUrl, appTok, `SELECT name FROM sqlite_master WHERE type='table' AND (name LIKE '%ohlc%' OR name LIKE '%candl%' OR name LIKE '%histor%') ORDER BY name`);
  console.log("\n== APP TURSO ohlcv tables:", rows.map(r=>r.name).join(", "));
} catch(e){ console.log("app turso ERR", String(e).slice(0,300)); }
