import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { queryRows } from "../charting/store";
import { isNepseTradingDay } from "../charting/calendar";
import { cleanBars, SCANNER_RULES_VERSION } from "./entry";
import { completedSessionDate } from "./session";
import { getSetupScan } from "./service";
import { simulatePortfolio, type Candidate, type DayBars, type Signals, type PortfolioResult } from "./portfolio";
import { scannerValidation } from "./validation";
import type { Bar } from "./types";

const file=()=>path.join(process.cwd(),"data","axion_scanner_paper.db");
type Snapshot={bars:[string,Bar][];signals:Candidate[]};
type Saved={version:string;lastDate:string;summary:PortfolioResult};
type State={state:string;latestDate:string|null;message:string};
const shared=globalThis as typeof globalThis & {__scannerPaperBusy?:boolean;__scannerPaperTimer?:ReturnType<typeof setInterval>;__scannerPaperState?:State};
function open(readonly=false) {
  return new Database(file(),readonly?{readonly:true,fileMustExist:true}:undefined);
}
export function readScannerPaper() {
  if(process.env.VERCEL) return {mode:"EXPERIMENTAL_PAPER_ONLY",validation:scannerValidation(),
    status:{state:"unavailable",latestDate:null,message:"Persistent paper research requires a server with a writable database."},ledger:null};
  let saved:Saved|null=null;
  if(fs.existsSync(file())) {
    const db=open(true);
    try{const r=db.prepare("SELECT body FROM summary WHERE id=1").get() as {body:string}|undefined;if(r)saved=JSON.parse(r.body);}
    finally{db.close();}
  }
  return {mode:"EXPERIMENTAL_PAPER_ONLY",validation:scannerValidation(),
    status:shared.__scannerPaperState??{state:"waiting",latestDate:saved?.lastDate??null,message:"Waiting for a completed session."},
    ledger:saved?.version===SCANNER_RULES_VERSION?saved.summary:null};
}
export async function tickScannerPaper():Promise<void> {
  if(shared.__scannerPaperBusy)return;
  shared.__scannerPaperBusy=true;
  let db:Database.Database|undefined;
  const status=(state:string,latestDate:string|null,message:string)=>{shared.__scannerPaperState={state,latestDate,message};};
  try {
    const scan=await getSetupScan(),date=scan.diagnostics.indexDate,cutoff=completedSessionDate();
    if(!date||date!==scan.dataDate||date>cutoff||!isNepseTradingDay(date)) {
      status("waiting",date,"Waiting for matching completed stock and index data.");return;
    }
    if((Date.parse(cutoff+"T00:00:00Z")-Date.parse(date+"T00:00:00Z"))/86400000>7) {
      status("stale",date,"Daily data is older than seven days. Paper updates are paused.");return;
    }
    if(fs.existsSync(file())) {
      const reader=open(true);
      try {
        const row=reader.prepare("SELECT body FROM summary WHERE id=1").get() as {body:string}|undefined;
        if(row){const saved=JSON.parse(row.body) as Saved;
          if(saved.version!==SCANNER_RULES_VERSION){status("version_mismatch",saved.lastDate,"The saved paper book uses different rules. It has been preserved.");return;}
          if(saved.lastDate>=date){status("up_to_date",saved.lastDate,"Paper research is up to date.");return;}
        }
      } finally {reader.close();}
    }
    db=open();db.exec("CREATE TABLE IF NOT EXISTS snapshots (date TEXT PRIMARY KEY, body TEXT NOT NULL); CREATE TABLE IF NOT EXISTS summary (id INTEGER PRIMARY KEY, body TEXT NOT NULL)");
    const prior=db.prepare("SELECT date,body FROM snapshots ORDER BY date").all() as {date:string;body:string}[];
    const last=prior.at(-1)?.date;
    if(last&&last>=date){status("up_to_date",last,"Paper research is up to date.");return;}
    const rows=await queryRows(`SELECT d.symbol,d.trade_date,d.open,d.high,d.low,d.close,d.volume
      FROM ohlcv_daily d JOIN symbols s ON s.symbol=d.symbol
      WHERE s.instrument_type='Equity' AND d.trade_date>=? AND d.trade_date<=?
      ORDER BY d.trade_date,d.symbol`,[last??date,date]);
    const grouped=new Map<string,[string,Bar][]>();
    for(const r of rows) {
      const d=String(r.trade_date);if((last&&d<=last)||!isNepseTradingDay(d))continue;
      const b={date:d,o:Number(r.open),h:Number(r.high),l:Number(r.low),c:Number(r.close),v:Number(r.volume??0)};
      if(!cleanBars([b]).length)continue;
      const a=grouped.get(d)??[];a.push([String(r.symbol),b]);grouped.set(d,a);
    }
    if((grouped.get(date)?.length??0)<100) {status("waiting",date,"The completed session has insufficient stock coverage.");return;}
    const candidates:Candidate[]=scan.top20.map(p=>({symbol:p.symbol,sector:p.sector,decision:{
      setup:p.setup as Candidate["decision"]["setup"],stage:"CONFIRMED",orderType:p.orderType,score:p.score.total,
      close:p.lastClose!,trigger:p.triggerPrice,entryLow:p.entryLow!,entryHigh:p.entryHigh!,stop:p.stopPrice,
      target1:p.target1,target2:p.target2,atr:0,date:p.signalDate!,scoreParts:p.score,reasons:p.reasons
    }}));
    const added=[...grouped].filter(([,bars])=>bars.length>=100).sort(([a],[b])=>a.localeCompare(b))
      .map(([d,bars])=>({date:d,snapshot:{bars,signals:d===date?candidates:[]}}));
    const days:DayBars=new Map(),signals:Signals=new Map();
    const insertSnapshot=(d:string,s:Snapshot)=>{days.set(d,new Map(s.bars));signals.set(d,s.signals);};
    for(const r of prior)insertSnapshot(r.date,JSON.parse(r.body));
    for(const r of added)insertSnapshot(r.date,r.snapshot);
    const dates=[...days.keys()].sort(),summary=simulatePortfolio(dates,days,signals,{openBook:true});
    const save=db.transaction(()=>{
      const existing=db!.prepare("SELECT body FROM summary WHERE id=1").get() as {body:string}|undefined;
      if(existing && (JSON.parse(existing.body) as Saved).lastDate>=date)return;
      const put=db!.prepare("INSERT OR IGNORE INTO snapshots(date,body) VALUES(?,?)");
      for(const r of added)put.run(r.date,JSON.stringify(r.snapshot));
      db!.prepare("INSERT INTO summary(id,body) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body")
        .run(JSON.stringify({version:SCANNER_RULES_VERSION,lastDate:date,summary} satisfies Saved));
    });
    save.immediate();
    status("completed",date,"Experimental paper research updated. No live orders are placed.");
  } catch(e) {status("error",null,e instanceof Error?e.message:"Paper research unavailable.");}
  finally {db?.close();shared.__scannerPaperBusy=false;}
}
export function startScannerPaper() {
  if(process.env.VERCEL||shared.__scannerPaperTimer)return;
  const tick=()=>{void tickScannerPaper();};
  setTimeout(tick,15000).unref();
  shared.__scannerPaperTimer=setInterval(tick,60000);shared.__scannerPaperTimer.unref();
}
