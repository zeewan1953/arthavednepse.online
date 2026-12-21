import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import os from "node:os";
import { gzipSync, gunzipSync } from "node:zlib";
import { createClient } from "@libsql/client";
import { Pool } from "pg";
import { isNepseTradingDay } from "../src/lib/charting/calendar";
import { completedSessionDate } from "../src/lib/scanner2/session";
import { SCANNER_RULES_VERSION, cleanBars, cleanIndexBars, entryFeatures, evaluateEntry, marketStates, ENTRY_POLICIES } from "../src/lib/scanner2/entry";
import { simulatePortfolio, PAPER_RULES, type DayBars, type Signals } from "../src/lib/scanner2/portfolio";
import type { Bar } from "../src/lib/scanner2/types";

if(fs.existsSync(".env.local"))process.loadEnvFile(".env.local");
const cutoff=completedSessionDate();
const pgUrl=process.env.CHART_DATABASE_URL, turl=process.env.CHART_TURSO_DATABASE_URL, token=process.env.CHART_TURSO_AUTH_TOKEN;
const pg=pgUrl?new Pool({connectionString:pgUrl,ssl:(pgUrl.includes("localhost")||pgUrl.includes("127.0.0.1"))?undefined:{rejectUnauthorized:false}}):null;
const chart=pg?null:createClient(turl&&token?{url:turl,authToken:token}:{url:pathToFileURL(path.resolve("data/chart.db")).href});
const app=createClient(process.env.TURSO_DATABASE_URL?{url:process.env.TURSO_DATABASE_URL,authToken:process.env.TURSO_AUTH_TOKEN}:{url:pathToFileURL(path.resolve("data/darisir.db")).href});
async function query(sql:string,args:string[]) {
  if(pg){let n=0;return (await pg.query(sql.replaceAll("?",()=>"$"+(++n)),args)).rows;}
  return (await chart!.execute({sql,args})).rows;
}
const validDays=new Map<string,boolean>();
function trading(d:string){let ok=validDays.get(d);if(ok==null){ok=isNepseTradingDay(d);validDays.set(d,ok);}return ok;}
const grouped=new Map<string,{sector:string;bars:Bar[]}>(),index:Bar[]=[];
let raw=0,calendarDropped=0;
try {
  const cacheFile=path.join(os.tmpdir(),"axion-scanner-history-v1.json.gz");
  const useCache=process.argv.includes("--cached")&&fs.existsSync(cacheFile);
  let indexMap:Map<string,Bar>;
  if(useCache) {
    const cached=JSON.parse(gunzipSync(fs.readFileSync(cacheFile)).toString());
    if(cached.cutoff!==cutoff)throw new Error("Research cache date differs. Run without --cached.");
    for(const [key,value] of cached.grouped)grouped.set(key,value);
    for(const b of cached.index)index.push(b);
    raw=cached.raw;calendarDropped=cached.calendarDropped;
    indexMap=new Map(index.map(b=>[b.date,b]));
    console.log("Loaded local research snapshot for "+cutoff);
  } else {
  for(let year=2011;year<=Number(cutoff.slice(0,4));year++) {
    const from=year+"-01-01",to=(year+"-12-31")<cutoff?year+"-12-31":cutoff;
    const rows=await query("SELECT d.symbol,d.trade_date,d.open,d.high,d.low,d.close,d.volume,s.sector FROM ohlcv_daily d LEFT JOIN symbols s ON s.symbol=d.symbol WHERE d.trade_date>=? AND d.trade_date<=? AND (d.symbol='NEPSE' OR s.instrument_type='Equity')",[from,to]);
    raw+=rows.length;
    for(const x of rows) {
      const date=String(x.trade_date);if(!trading(date)){calendarDropped++;continue;}
      const b:Bar={date,o:Number(x.open),h:Number(x.high),l:Number(x.low),c:Number(x.close),v:Number(x.volume??0)};
      const symbol=String(x.symbol);
      if(symbol==="NEPSE"){index.push(b);continue;}
      let s=grouped.get(symbol);if(!s){s={sector:String(x.sector??"Unknown"),bars:[]};grouped.set(symbol,s);}s.bars.push(b);
    }
    console.log("Loaded "+year+" ("+rows.length+" rows)");
  }
  const recent=await app.execute({sql:"SELECT tradeDate,open,high,low,close,volume FROM index_daily WHERE indexName=? ORDER BY tradeDate DESC LIMIT 320",args:["NEPSE Index"]});
  indexMap=new Map(index.map(b=>[b.date,b]));
  for(const x of recent.rows){const date=String(x.tradeDate);if(date<=cutoff&&trading(date))indexMap.set(date,{date,o:Number(x.open),h:Number(x.high),l:Number(x.low),c:Number(x.close),v:Number(x.volume??0)});}

    fs.writeFileSync(cacheFile,gzipSync(JSON.stringify({cutoff,grouped:[...grouped],index:[...indexMap.values()],raw,calendarDropped})));
  }
  const idx=cleanIndexBars([...indexMap.values()]),states=marketStates(idx);
  const days:DayBars=new Map(),allSignals=new Map(ENTRY_POLICIES.map(p=>[p.id,new Map() as Signals]));
  let valid=0,stockCount=0;
  const totals:Record<string,number>={};
  for(const [symbol,s] of grouped) {
    const bars=cleanBars(s.bars),features=entryFeatures(bars);valid+=bars.length;
    if(bars.length>=200)stockCount++;
    for(let i=0;i<bars.length;i++){
      const b=bars[i];if(b.date<"2012-01-01")continue;
      let day=days.get(b.date);if(!day){day=new Map();days.set(b.date,day);}day.set(symbol,b);
      if(i<199||!states.has(b.date))continue;
      for(const policy of ENTRY_POLICIES) {
        const decision=evaluateEntry(bars,features,i,states.get(b.date),policy);
        if(!decision||decision.stage!=="CONFIRMED")continue;
        const signals=allSignals.get(policy.id)!;
        const list=signals.get(b.date)??[];list.push({symbol,sector:s.sector,decision});signals.set(b.date,list);
        totals[policy.id]=(totals[policy.id]??0)+1;
      }
    }
  }
  for(const signals of allSignals.values())for(const [date,list] of signals){
    list.sort((a,b)=>b.decision.score-a.decision.score||a.symbol.localeCompare(b.symbol));
    const count=new Map<string,number>(),chosen:typeof list=[];
    for(const c of list){const k=/^(unknown|)$/i.test(c.sector)?c.symbol:c.sector;
      if((count.get(k)??0)>=4)continue;count.set(k,(count.get(k)??0)+1);chosen.push(c);if(chosen.length===20)break;}
    signals.set(date,chosen);
  }
  const dates=idx.map(b=>b.date).filter(d=>d>="2012-01-01"&&d<=cutoff);
  if(dates.length<250||!stockCount)throw new Error("Insufficient historical data");
  const phase=(id:string,from:string,to:string)=>simulatePortfolio(dates.filter(d=>d>=from&&d<=to),days,allSignals.get(id)!);
  const comparisons=ENTRY_POLICIES.map(p=>({id:p.id,
    train:phase(p.id,"2012-01-01","2019-12-31"),validation:phase(p.id,"2020-01-01","2022-12-31")}));
  // Select using only the earlier two periods. The latest period is evaluated once.
  const ranked=comparisons.filter(x=>x.train.trades>=30&&x.validation.trades>=30&&
    (x.train.profitFactor??0)>1&&(x.validation.profitFactor??0)>1&&x.validation.portfolioReturnPct>0)
    .sort((a,b)=>b.validation.portfolioReturnPct/Math.max(1,b.validation.maxDrawdownPct)-a.validation.portfolioReturnPct/Math.max(1,a.validation.maxDrawdownPct));
  const selected=ranked[0]??comparisons[0];
  const holdout=phase(selected.id,"2023-01-01",cutoff);
  const report={rulesVersion:SCANNER_RULES_VERSION,createdAt:new Date().toISOString(),cutoff,source:"Configured chart OHLCV and recent app index",
    selectedPolicy:selected.id,selectionPassed:ranked.length>0,
    data:{symbols:grouped.size,historyReady:stockCount,rawRows:raw,validEquityBars:valid,calendarDropped,indexBars:idx.length,confirmedSignals:totals[selected.id]??0,
      firstIndex:idx[0]?.date,lastIndex:idx.at(-1)?.date},
    assumptions:{...PAPER_RULES,entry:"Next indexed session open within zone, or a limit touched for support retests. Limit fills use the limit or better.",
      exits:"Stop first when both levels touched; targets begin after entry day; T1 full exit or 10 observed sessions; end marks liquidated",
      selection:"Minimum 30 trades and profit factor above 1 in both early periods, ranked by validation return divided by drawdown. Fallback is baseline.",
      limitations:"Current equity list creates survivorship bias. Daily OHLC cannot prove fills. No settlement, price-limit queue, corporate-action adjustment or market impact model. Fees are estimates. Historical split is retrospective."},
    comparisons,train:selected.train,validation:selected.validation,holdout};
  fs.mkdirSync("audit",{recursive:true});fs.writeFileSync("audit/scanner_entry_validation.json",JSON.stringify(report,null,2));
  fs.writeFileSync("src/lib/scanner2/validation-snapshot.json",JSON.stringify(report,null,2)+"\n");
  console.log(JSON.stringify({selectedPolicy:report.selectedPolicy,selectionPassed:report.selectionPassed,comparisons:comparisons.map(x=>({id:x.id,train:[x.train.trades,x.train.winPct,x.train.portfolioReturnPct,x.train.profitFactor],validation:[x.validation.trades,x.validation.winPct,x.validation.portfolioReturnPct,x.validation.profitFactor]})),holdout},null,2));
} finally {chart?.close();app.close();await pg?.end();}
