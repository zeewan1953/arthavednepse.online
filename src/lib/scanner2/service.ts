import { getIndexDaily } from "@/lib/db";
import { queryRows } from "@/lib/charting/store";
import { runScan, type ScanOutput } from "@/lib/scanner2/scan";
import { isNepseTradingDay } from "@/lib/charting/calendar";
import { completedSessionDate } from "@/lib/scanner2/session";
import type { Bar } from "@/lib/scanner2/types";

export type SetupScanResult=ScanOutput & {completedThrough:string;dataDate:string|null;scanMs:number;source:string};
const g=globalThis as typeof globalThis & {__entryScanV6?:{at:number;value:SetupScanResult};__entryScanV6Job?:Promise<SetupScanResult>};
async function load():Promise<SetupScanResult> {
  const start=Date.now(),cutoff=completedSessionDate();
  const from=new Date(Date.parse(cutoff+"T00:00:00Z")-2*366*86400000).toISOString().slice(0,10);
  const [rows,recentIndex]=await Promise.all([queryRows(`SELECT d.symbol,d.trade_date,d.open,d.high,d.low,d.close,d.volume,s.sector
    FROM ohlcv_daily d LEFT JOIN symbols s ON s.symbol=d.symbol
    WHERE d.trade_date>=? AND d.trade_date<=? AND (d.symbol='NEPSE' OR s.instrument_type='Equity')
    ORDER BY d.symbol,d.trade_date`,[from,cutoff]),getIndexDaily("NEPSE Index",320).catch(()=>[])]);
  const index:Bar[]=[],grouped=new Map<string,{symbol:string;sector:string;bars:Bar[]}>();
  let dataDate:string|null=null;
  const days=new Map<string,boolean>();
  const trading=(d:string)=>{let v=days.get(d);if(v==null){v=isNepseTradingDay(d);days.set(d,v);}return v;};
  for(const r of rows) {
    if(!trading(String(r.trade_date)))continue;
    const b={date:String(r.trade_date),o:Number(r.open),h:Number(r.high),l:Number(r.low),c:Number(r.close),v:Number(r.volume??0)};
    const symbol=String(r.symbol);
    if(symbol==="NEPSE"){index.push(b);continue;}
    let s=grouped.get(symbol);
    if(!s){s={symbol,sector:String(r.sector??"Unknown"),bars:[]};grouped.set(symbol,s);}
    s.bars.push(b);if(!dataDate||b.date>dataDate)dataDate=b.date;
  }
  const mergedIndex=new Map(index.map(b=>[b.date,b]));
  for(const r of recentIndex) if(r.tradeDate<=cutoff && trading(r.tradeDate)) mergedIndex.set(r.tradeDate,{date:r.tradeDate,o:r.open,h:r.high,l:r.low,c:r.close,v:r.volume??0});
  const symbols=[...grouped.values()].map(s=>({...s,meta:{minTurnover:0,minPrice:0}}));
  return {...runScan(symbols,[...mergedIndex.values()].sort((a,b)=>a.date.localeCompare(b.date))),completedThrough:cutoff,dataDate,scanMs:Date.now()-start,source:"chart daily OHLCV"};
}
function refresh():Promise<SetupScanResult> {
  if(!g.__entryScanV6Job) g.__entryScanV6Job=load().then(value=>{g.__entryScanV6={at:Date.now(),value};return value;}).finally(()=>{g.__entryScanV6Job=undefined;});
  return g.__entryScanV6Job;
}
export async function getSetupScan():Promise<SetupScanResult> {
  const cached=g.__entryScanV6;
  if(cached) {
    if(Date.now()-cached.at>=300000)void refresh().catch(()=>{});
    return cached.value;
  }
  return refresh();
}
