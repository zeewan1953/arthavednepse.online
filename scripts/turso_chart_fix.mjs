// Chart DB on Turso: the app DB and chart DB must be SEPARATE databases.
// Steps:
// 1. Drop chart-only pollution from the app DB is handled elsewhere.
// 2. Here: create chart tables in a fresh Turso database (chart URL env).
//    If CHART_TURSO_DATABASE_URL points at the same DB as TURSO_DATABASE_URL,
//    this script still works: it creates chart tables alongside (names do not
//    collide except `symbols` exists only in chart). Prefer a separate DB.
import { createClient } from "@libsql/client";
import Database from "better-sqlite3";
import fs from "node:fs";

const url = process.env.CHART_TURSO_DATABASE_URL;
const token = process.env.CHART_TURSO_AUTH_TOKEN;
if (!url || !token) { console.error("missing CHART_TURSO_* env"); process.exit(1); }
const remote = createClient({ url, authToken: token });
const local = new Database("data/chart.db", { readonly: true });
function qident(n){return '"'+String(n).replaceAll('"','""')+'"';}

// 1) schema (tables first, indexes after; ignore "already exists")
const schema = local.prepare("SELECT type,name,sql FROM sqlite_master WHERE type IN ('table','index') AND name NOT LIKE 'sqlite_%' AND sql IS NOT NULL ORDER BY CASE type WHEN 'table' THEN 0 ELSE 1 END, name").all();
for (const s of schema) { try{ await remote.execute(s.sql); }catch(e){ console.log("schema warn", s.name, e.message?.slice(0,120)); } }

// 2) keep tables that belong to chart DB only (drop NONE here; app tables stay)
const keep = new Set(["symbols","ohlcv_daily","ohlcv_intraday","corporate_actions","market_calendar","source_snapshots","data_quality","level_scans","level_picks","probability_forecasts","breakout0_signals","chart_watchlist","user_chart_layouts","job_runs","live_ticks"]);
const tables = local.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(r=>r.name).filter(t=>keep.has(t));
const BATCH=400;
const pkOf=(t)=>local.prepare(`PRAGMA table_info(${qident(t)})`).all().filter(c=>c.pk>0).map(c=>c.name);
for (const t of tables){
  const cols=local.prepare(`PRAGMA table_info(${qident(t)})`).all().map(r=>r.name);
  if(!cols.length) continue;
  const count=local.prepare(`SELECT COUNT(*) AS n FROM ${qident(t)}`).get().n;
  if(!count){console.log(t,"0 rows");continue;}
  const hasPk=pkOf(t).length>0;
  if(!hasPk){ console.log(t,"no PK -> clear remote"); await remote.execute(`DELETE FROM ${qident(t)}`); }
  const colList=cols.map(qident).join(","), ph=cols.map(()=>"?").join(",");
  const ins=`INSERT OR REPLACE INTO ${qident(t)} (${colList}) VALUES (${ph})`;
  const t0=Date.now(); let buf=[],done=0;
  const flush=async()=>{ if(!buf.length)return; await remote.batch(buf.map(r=>({sql:ins,args:cols.map(c=>r[c]??null)})),"write"); done+=buf.length; buf=[]; };
  for(const row of local.prepare(`SELECT * FROM ${qident(t)}`).iterate()){ buf.push(row); if(buf.length>=BATCH) await flush(); }
  await flush();
  console.log(t,`${done}/${count} rows in ${Date.now()-t0}ms`);
}
local.close();
console.log("chart DONE");
