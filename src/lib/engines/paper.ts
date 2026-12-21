import "server-only";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createClient, type Client } from "@libsql/client";
import { queryRows } from "../charting/store";
import { isNepseTradingDay } from "../charting/calendar";
import { cleanBars, SCANNER_RULES_VERSION } from "../scanner2/entry";
import { simulatePortfolio, type Candidate, type DayBars, type Signals } from "../scanner2/portfolio";
import type { Bar } from "../scanner2/types";
import { VENUS_RULES_VERSION } from "../venus/indicator";
import { getEngineOverview } from "./service";
import type { EngineName, PaperOverview } from "./types";

export const BOOK_VERSION=SCANNER_RULES_VERSION+"+"+VENUS_RULES_VERSION;
const schema=`CREATE TABLE IF NOT EXISTS engine_paper_snapshots (
 book_version TEXT NOT NULL, session_date TEXT NOT NULL, body TEXT NOT NULL,
 PRIMARY KEY(book_version,session_date));
 CREATE TABLE IF NOT EXISTS engine_paper_state (
 book_version TEXT PRIMARY KEY, last_date TEXT NOT NULL, updated_at TEXT NOT NULL, body TEXT NOT NULL);`;
type Snapshot={bars:[string,Bar][];signals:Record<EngineName,Candidate[]>};
type Saved={books:PaperOverview["books"]};
const shared=globalThis as typeof globalThis & {__enginePaperBusy?:boolean;__enginePaperTimer?:ReturnType<typeof setInterval>;__enginePaperMessage?:string};
let client:Client|undefined,localInit:Promise<void>|undefined;
function connection():Client|null {
  if(client)return client;
  if(process.env.VERCEL==="1") {
    const url=process.env.ENGINE_PAPER_DATABASE_URL||process.env.TURSO_DATABASE_URL;
    const token=process.env.ENGINE_PAPER_AUTH_TOKEN||process.env.TURSO_AUTH_TOKEN;
    if(!url||!token)return null;
    client=createClient({url,authToken:token});
  } else {
    const dir=path.join(process.cwd(),"data");fs.mkdirSync(dir,{recursive:true});
    client=createClient({url:pathToFileURL(path.join(dir,"engine_paper.db")).href});
  }
  return client;
}
async function prepareLocal(c:Client) {
  if(process.env.VERCEL==="1")return;
  if(!localInit)localInit=c.executeMultiple(schema).then(()=>{}).catch(e=>{localInit=undefined;throw e;});
  await localInit;
}
const empty=(message:string):PaperOverview=>({available:false,message,lastDate:null,updatedAt:null,books:[]});
export async function readEnginePaper():Promise<PaperOverview> {
  const c=connection();if(!c)return empty("Persistent paper storage is not configured.");
  try {
    await prepareLocal(c);
    const r=await c.execute({sql:"SELECT last_date,updated_at,body FROM engine_paper_state WHERE book_version=?",args:[BOOK_VERSION]});
    if(!r.rows.length)return {available:true,message:shared.__enginePaperMessage??"Waiting for a completed session.",lastDate:null,updatedAt:null,books:[]};
    const row=r.rows[0],saved=JSON.parse(String(row.body)) as Saved;
    return {available:true,message:shared.__enginePaperMessage??"Paper records are up to date.",
      lastDate:String(row.last_date),updatedAt:String(row.updated_at),books:saved.books};
  } catch {return empty("Persistent paper storage is not ready. Existing records have been preserved.");}
}
export async function tickEnginePaper():Promise<PaperOverview> {
  if(shared.__enginePaperBusy)return readEnginePaper();
  shared.__enginePaperBusy=true;
  try {
    const c=connection();if(!c){shared.__enginePaperMessage="Persistent paper storage is not configured.";return readEnginePaper();}
    await prepareLocal(c);
    // On Vercel the schema is installed explicitly after a database backup.
    await c.execute("SELECT book_version FROM engine_paper_state LIMIT 1");
    const overview=await getEngineOverview(),date=overview.dataDate;
    if(!overview.fresh||!date||!isNepseTradingDay(date)) {
      shared.__enginePaperMessage="Waiting for matching, recent completed stock and index data.";return readEnginePaper();
    }
    const old=await c.execute({sql:"SELECT last_date FROM engine_paper_state WHERE book_version=?",args:[BOOK_VERSION]});
    const last=old.rows.length?String(old.rows[0].last_date):null;
    if(last&&last>=date){shared.__enginePaperMessage="Paper records are up to date.";return readEnginePaper();}
    const rows=await queryRows(`SELECT d.symbol,d.trade_date,d.open,d.high,d.low,d.close,d.volume
      FROM ohlcv_daily d JOIN symbols s ON s.symbol=d.symbol
      WHERE s.instrument_type='Equity' AND d.trade_date>=? AND d.trade_date<=?
      ORDER BY d.trade_date,d.symbol`,[last??date,date]);
    const byDate=new Map<string,[string,Bar][]>();
    for(const r of rows) {
      const d=String(r.trade_date);if((last&&d<=last)||!isNepseTradingDay(d))continue;
      const b={date:d,o:Number(r.open),h:Number(r.high),l:Number(r.low),c:Number(r.close),v:Number(r.volume??0)};
      if(!cleanBars([b]).length)continue;
      const a=byDate.get(d)??[];a.push([String(r.symbol),b]);byDate.set(d,a);
    }
    if((byDate.get(date)?.length??0)<100) {
      shared.__enginePaperMessage="The completed session has insufficient stock coverage.";return readEnginePaper();
    }
    const candidates=(engine:EngineName):Candidate[]=>overview[engine==="MERCURY"?"mercury":"venus"].signals
      .filter(s=>s.approved&&s.decision.date===date&&s.decision.setup!=="LIQUIDITY_SWEEP")
      .map(s=>({symbol:s.symbol,sector:s.sector,decision:s.decision as Candidate["decision"],observedAt:s.observedAt}));
    const added=[...byDate].filter(([,bars])=>bars.length>=100).sort(([a],[b])=>a.localeCompare(b))
      .map(([d,bars])=>({date:d,snapshot:{bars,signals:{MERCURY:d===date?candidates("MERCURY"):[],VENUS:d===date?candidates("VENUS"):[]}} as Snapshot}));
    const tx=await c.transaction("write");
    try {
      const current=await tx.execute({sql:"SELECT last_date FROM engine_paper_state WHERE book_version=?",args:[BOOK_VERSION]});
      if(current.rows.length&&String(current.rows[0].last_date)>=date){await tx.rollback();return readEnginePaper();}
      const prior=await tx.execute({sql:"SELECT session_date,body FROM engine_paper_snapshots WHERE book_version=? ORDER BY session_date",args:[BOOK_VERSION]});
      const snapshots=new Map<string,Snapshot>();
      for(const r of prior.rows)snapshots.set(String(r.session_date),JSON.parse(String(r.body)) as Snapshot);
      for(const a of added) {
        await tx.execute({sql:"INSERT OR IGNORE INTO engine_paper_snapshots(book_version,session_date,body) VALUES(?,?,?)",args:[BOOK_VERSION,a.date,JSON.stringify(a.snapshot)]});
        if(!snapshots.has(a.date))snapshots.set(a.date,a.snapshot);
      }
      const dates=[...snapshots.keys()].sort(),days:DayBars=new Map();
      for(const [d,s] of snapshots)days.set(d,new Map(s.bars));
      const books=(["MERCURY","VENUS"] as const).map(engine=>{
        const signals:Signals=new Map();for(const [d,s] of snapshots)signals.set(d,s.signals[engine]);
        const summary=simulatePortfolio(dates,days,signals,{openBook:true});
        return {engine,summary,trades:summary.allTrades??[],positions:summary.openPositions??[]};
      });
      const updatedAt=new Date().toISOString();
      await tx.execute({sql:`INSERT INTO engine_paper_state(book_version,last_date,updated_at,body) VALUES(?,?,?,?)
        ON CONFLICT(book_version) DO UPDATE SET last_date=excluded.last_date,updated_at=excluded.updated_at,body=excluded.body`,
        args:[BOOK_VERSION,date,updatedAt,JSON.stringify({books} satisfies Saved)]});
      await tx.commit();
      shared.__enginePaperMessage="Paper records updated. Only historically approved signals can open simulated positions.";
    } catch(e){await tx.rollback().catch(()=>{});throw e;} finally {tx.close();}
  } catch {
    shared.__enginePaperMessage="Paper update could not complete. Existing records have been preserved.";
  } finally {shared.__enginePaperBusy=false;}
  return readEnginePaper();
}
export function startEnginePaper() {
  if(process.env.VERCEL||shared.__enginePaperTimer)return;
  const tick=()=>{void tickEnginePaper();};
  setTimeout(tick,20000).unref();
  shared.__enginePaperTimer=setInterval(tick,300000);shared.__enginePaperTimer.unref();
}

