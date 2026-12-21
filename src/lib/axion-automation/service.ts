import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { CONFIGS, features, indexGate, signalAt, validBar } from "./engine";
import { advanceLedger, newLedger, type Candidate, type Ledger } from "./ledger";
import { isNepseTradingDay } from "../charting/calendar";
import type { Bar } from "../scanner2/types";

const DATA=path.join(process.cwd(),"data");
const LEDGER=path.join(DATA,"axion_automation_paper.db");
const cfg=CONFIGS[4]; // Experimental baseline. The frozen holdout did not pass.
type Status={state:string; latestDate:string|null; message:string; checkedAt:string};
const shared=globalThis as typeof globalThis & {__axionPaperStatus?:Status; __axionPaperBusy?:boolean};
function status(state:string,latestDate:string|null,message:string):Status {
  const previous=shared.__axionPaperStatus;
  if(previous && previous.state===state && previous.latestDate===latestDate && previous.message===message && Date.now()-Date.parse(previous.checkedAt)<600000) return previous;
  const result=shared.__axionPaperStatus={state,latestDate,message,checkedAt:new Date().toISOString()};
  try {
    const db=openLedger();
    try {
      db.exec("CREATE TABLE IF NOT EXISTS cycle_status (id INTEGER PRIMARY KEY, body TEXT NOT NULL)");
      db.prepare("INSERT INTO cycle_status(id,body) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body").run(JSON.stringify(result));
    } finally {db.close();}
  } catch { /* Status remains available in this process. */ }
  return result;
}
function localClock() {
  const parts=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Kathmandu",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date());
  const v=(k:string)=>parts.find(p=>p.type===k)?.value??"";
  return {date:v("year")+"-"+v("month")+"-"+v("day"),minutes:Number(v("hour"))*60+Number(v("minute"))};
}
function ageDays(a:string,b:string) {return (Date.parse(a+"T00:00:00Z")-Date.parse(b+"T00:00:00Z"))/86400000;}
function openLedger() {
  const db=new Database(LEDGER);
  db.pragma("journal_mode = WAL");
  db.exec("CREATE TABLE IF NOT EXISTS ledger (id INTEGER PRIMARY KEY CHECK(id=1), body TEXT NOT NULL)");
  return db;
}
export function readPaperStatus() {
  let ledger:Ledger|null=null;
  let savedStatus:Status|null=null;
  if(fs.existsSync(LEDGER)) {
    const db=new Database(LEDGER,{readonly:true,fileMustExist:true});
    try {const row=db.prepare("SELECT body FROM ledger WHERE id=1").get() as {body:string}|undefined; if(row) ledger=JSON.parse(row.body);
      const hasStatus=db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='cycle_status'").get();
      if(hasStatus) {const st=db.prepare("SELECT body FROM cycle_status WHERE id=1").get() as {body:string}|undefined; if(st) savedStatus=JSON.parse(st.body);}
    }
    finally {db.close();}
  }
  return {mode:"EXPERIMENTAL_PAPER_ONLY",validation:"FAILED",targetWinRate:70,config:cfg,
    status:shared.__axionPaperStatus??savedStatus,ledger:ledger?{cash:ledger.cash,lastDate:ledger.lastDate,positions:ledger.positions,
      pending:ledger.pending.length,halted:ledger.halted??false,equity:ledger.lastEquity??null,closed:ledger.trades.length,wins:ledger.trades.filter(t=>t.net>0).length,
      recentTrades:ledger.trades.slice(-20).reverse()}:null};
}
export async function tickPaperAutomation():Promise<Status> {
  if(shared.__axionPaperBusy) return status("busy",null,"A paper cycle is already running.");
  shared.__axionPaperBusy=true;
  let chart:Database.Database|undefined, recent:Database.Database|undefined, store:Database.Database|undefined;
  try {
    chart=new Database(path.join(DATA,"chart.db"),{readonly:true,fileMustExist:true});
    recent=new Database(path.join(DATA,"darisir.db"),{readonly:true,fileMustExist:true});
    const clock=localClock();
    const cutoff=clock.minutes>=930?clock.date:new Date(Date.parse(clock.date+"T00:00:00Z")-86400000).toISOString().slice(0,10);
    const completed=(recent.prepare("SELECT s.tradeDate d FROM stock_daily_ohlcv s WHERE s.tradeDate<=? AND EXISTS (SELECT 1 FROM index_daily i WHERE i.indexName='NEPSE Index' AND i.tradeDate=s.tradeDate) GROUP BY s.tradeDate HAVING COUNT(DISTINCT s.symbol)>=100 ORDER BY s.tradeDate DESC").all(cutoff) as {d:string}[]).filter(r=>isNepseTradingDay(r.d));
    const latest={d:completed[0]?.d??null};
    if(!latest.d) return status("waiting",null,"No completed matching stock and index session.");
    if(ageDays(clock.date,latest.d)>7) return status("stale",latest.d,"Daily data is older than seven calendar days. New paper fills are paused.");
    store=openLedger();
    const row=store.prepare("SELECT body FROM ledger WHERE id=1").get() as {body:string}|undefined;
    const current:Ledger=row?JSON.parse(row.body):newLedger();
    if(current.lastDate && current.lastDate>=latest.d) return status("up_to_date",latest.d,"No new completed session.");
    const cIndex=chart.prepare("SELECT trade_date date,open o,high h,low l,close c,volume v FROM ohlcv_daily WHERE symbol='NEPSE' AND trade_date<=? ORDER BY trade_date DESC LIMIT 260").all(latest.d) as Bar[];
    const rIndex=recent.prepare("SELECT tradeDate date,open o,high h,low l,close c,COALESCE(volume,0) v FROM index_daily WHERE indexName='NEPSE Index' AND tradeDate<=? ORDER BY tradeDate").all(latest.d) as Bar[];
    const mergedIndex=new Map([...cIndex,...rIndex].filter(validBar).map(b=>[b.date,b]));
    const gate=indexGate([...mergedIndex.values()].sort((a,b)=>a.date.localeCompare(b.date)));
    const sessions=(recent.prepare("SELECT tradeDate d FROM stock_daily_ohlcv WHERE tradeDate<=? AND tradeDate>? GROUP BY tradeDate HAVING COUNT(DISTINCT symbol)>=100 ORDER BY tradeDate").all(latest.d,current.lastDate??"") as {d:string}[])
      .map(r=>r.d).filter(d=>gate.has(d)&&isNepseTradingDay(d));
    const dates=current.lastDate?sessions:[latest.d];
    const symbols=(chart.prepare("SELECT symbol FROM symbols WHERE instrument_type='Equity'").all() as {symbol:string}[]);
    const hist=chart.prepare("SELECT trade_date date,open o,high h,low l,close c,volume v FROM ohlcv_daily WHERE symbol=? AND trade_date<=? ORDER BY trade_date DESC LIMIT 260");
    const fresh=recent.prepare("SELECT tradeDate date,open o,high h,low l,close c,COALESCE(volume,0) v FROM stock_daily_ohlcv WHERE symbol=? AND tradeDate<=? ORDER BY tradeDate");
    const byDate=new Map<string,{bars:Record<string,Bar>;signals:Candidate[]}>();
    for(const d of dates) byDate.set(d,{bars:{},signals:[]});
    for(const {symbol} of symbols) {
      const h=hist.all(symbol,latest.d) as Bar[], r=fresh.all(symbol,latest.d) as Bar[];
      const merged=new Map([...h,...r].filter(validBar).map(b=>[b.date,b]));
      const bars=[...merged.values()].sort((a,b)=>a.date.localeCompare(b.date));
      if(bars.length<201) continue;
      const f=features(bars);
      for(let i=200;i<bars.length;i++) {
        const day=byDate.get(bars[i].date); if(!day) continue;
        day.bars[symbol]=bars[i];
        const sig=signalAt(bars,f,i,gate.get(bars[i].date)===true,cfg);
        if(sig) day.signals.push({symbol,signal:sig});
      }
    }
    // Re-read inside an immediate transaction to prevent duplicate cycles across processes.
    const commit=store.transaction(()=>{
      const saved=store!.prepare("SELECT body FROM ledger WHERE id=1").get() as {body:string}|undefined;
      let ledger:Ledger=saved?JSON.parse(saved.body):newLedger();
      for(const d of dates) {const day=byDate.get(d)!; if(Object.keys(day.bars).length) ledger=advanceLedger(ledger,d,day.bars,day.signals,cfg);}
      store!.prepare("INSERT INTO ledger(id,body) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body").run(JSON.stringify(ledger));
    });
    commit.immediate();
    return status("completed",latest.d,"Experimental paper cycle completed.");
  } catch(e) {
    return status("error",null,e instanceof Error?e.message:"Paper cycle failed.");
  } finally {
    chart?.close(); recent?.close(); store?.close(); shared.__axionPaperBusy=false;
  }
}
export function startPaperAutomation() {
  const g=globalThis as typeof globalThis & {__axionPaperTimer?:ReturnType<typeof setInterval>};
  if(g.__axionPaperTimer) return;
  const run=()=>{void tickPaperAutomation();};
  setTimeout(run,1000).unref();
  g.__axionPaperTimer=setInterval(run,60000);
  g.__axionPaperTimer.unref();
}
