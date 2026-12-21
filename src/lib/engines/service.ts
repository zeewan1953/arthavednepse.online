import "server-only";
import { queryRows } from "../charting/store";
import { isNepseTradingDay } from "../charting/calendar";
import { createClient } from "@libsql/client";
import { pathToFileURL } from "node:url";
import path from "node:path";
import fs from "node:fs";
import { completedSessionDate } from "../scanner2/session";
import { cleanBars, cleanIndexBars, marketStates } from "../scanner2/entry";
import { latestSignals, MERCURY_RULES_VERSION } from "../mercury/strategy";
import mercuryReport from "../mercury/validation.json";
import type { Bar } from "../scanner2/types";
import { indicatorPoints, evaluateVenus, VENUS_RULES_VERSION } from "../venus/indicator";
import venusReport from "../venus/indicator-validation.json";
import { scanMercury } from "../mercury/scanner";
import { analyzeVenus } from "../venus/smc";
import type { OhlcvCandle } from "../db";
import type { EngineOverview, EngineSignal, LegacyObservation, ValidationSummary } from "./types";

const MERCURY_SUSPENDED = false;
const shared=globalThis as typeof globalThis & {__engineOverview?:{at:number;value:EngineOverview};__engineOverviewJob?:Promise<EngineOverview>};
function mercuryValidation():ValidationSummary {
  // Mercury now reports its own sweep backtest, which includes commission and
  // slippage. A stale report never counts as a pass.
  const r = mercuryReport as { rulesVersion?: string; holdout?: { trades?: number; winPct?: number; portfolioReturnPct?: number; profitFactor?: number | null; maxDrawdownPct?: number; from?: string; to?: string } };
  if (r.rulesVersion !== MERCURY_RULES_VERSION || !r.holdout) {
    return { passed: false, trades: 0, winPct: 0, returnPct: 0, profitFactor: null, drawdownPct: 0, from: "", to: "" };
  }
  const h = r.holdout, trades = h.trades ?? 0, winPct = h.winPct ?? 0, profitFactor = h.profitFactor ?? null;
  const passed = trades >= 30 && winPct >= 70 && (profitFactor ?? 0) > 1;
  return { passed, trades, winPct, returnPct: h.portfolioReturnPct ?? 0, profitFactor,
    drawdownPct: h.maxDrawdownPct ?? 0, from: h.from ?? "", to: h.to ?? "" };
}
function venusValidation():ValidationSummary {
  const h=venusReport.holdout;
  return {passed:venusReport.rulesVersion===VENUS_RULES_VERSION&&venusReport.passed,trades:h.trades,
    winPct:h.winPct,returnPct:h.portfolioReturnPct,profitFactor:h.profitFactor,drawdownPct:h.maxDrawdownPct,from:h.from,to:h.to};
}
async function recentIndexBars():Promise<Bar[]> {
  const local=path.join(process.cwd(),"data","darisir.db");
  if(!process.env.TURSO_DATABASE_URL&&!fs.existsSync(local))return [];
  const c=createClient(process.env.TURSO_DATABASE_URL?{url:process.env.TURSO_DATABASE_URL,authToken:process.env.TURSO_AUTH_TOKEN}:{url:pathToFileURL(local).href});
  try {
    const r=await c.execute({sql:"SELECT tradeDate,open,high,low,close,volume FROM index_daily WHERE indexName=? ORDER BY tradeDate DESC LIMIT 320",args:["NEPSE Index"]});
    return r.rows.map(x=>({date:String(x.tradeDate),o:Number(x.open),h:Number(x.high),l:Number(x.low),c:Number(x.close),v:Number(x.volume??0)})).reverse();
  } finally {c.close();}
}
async function load():Promise<EngineOverview> {
  const cutoff=completedSessionDate(),from=new Date(Date.parse(cutoff+"T00:00:00Z")-2*366*86400000).toISOString().slice(0,10);
  const [rows,recentIndex]=await Promise.all([
    queryRows(`SELECT d.symbol,d.trade_date,d.open,d.high,d.low,d.close,d.volume,s.sector
      FROM ohlcv_daily d LEFT JOIN symbols s ON s.symbol=d.symbol
      WHERE d.trade_date>=? AND d.trade_date<=? AND (d.symbol='NEPSE' OR s.instrument_type='Equity')
      ORDER BY d.symbol,d.trade_date`,[from,cutoff]),recentIndexBars().catch(()=>[])
  ]);
  const grouped=new Map<string,{symbol:string;sector:string;bars:Bar[]}>(),index:Bar[]=[];
  const days=new Map<string,boolean>();
  const trading=(d:string)=>{let v=days.get(d);if(v==null){v=isNepseTradingDay(d);days.set(d,v);}return v;};
  for(const r of rows) {
    const date=String(r.trade_date);if(!trading(date))continue;
    const b={date,o:Number(r.open),h:Number(r.high),l:Number(r.low),c:Number(r.close),v:Number(r.volume??0)};
    const symbol=String(r.symbol);
    if(symbol==="NEPSE"){index.push(b);continue;}
    let g=grouped.get(symbol);if(!g){g={symbol,sector:String(r.sector??"Unknown"),bars:[]};grouped.set(symbol,g);}g.bars.push(b);
  }
  const idxMap=new Map(index.map(b=>[b.date,b]));
  for(const r of recentIndex)if(r.date<=cutoff&&trading(r.date))idxMap.set(r.date,r);
  const idx=cleanIndexBars([...idxMap.values()]),indexDate=idx.at(-1)?.date??null,market=marketStates(idx);
  const symbols=[...grouped.values()].map(g=>({...g,bars:cleanBars(g.bars),meta:{minTurnover:0,minPrice:0}})).filter(g=>g.bars.length);
  const dataDate=symbols.reduce<string|null>((d,g)=>!d||g.bars.at(-1)!.date>d?g.bars.at(-1)!.date:d,null);
  const age=dataDate?(Date.parse(cutoff+"T00:00:00Z")-Date.parse(dataDate+"T00:00:00Z"))/86400000:Infinity;
  const indexFresh=!!indexDate&&(!!dataDate&&Math.abs(Date.parse(dataDate+"T00:00:00Z")-Date.parse(indexDate+"T00:00:00Z"))<=7*86400000);
  const fresh=!!dataDate&&indexFresh&&age<=7&&symbols.filter(s=>s.bars.at(-1)?.date===dataDate).length>=100;
  const mv=MERCURY_SUSPENDED?{passed:false,trades:0,winPct:0,returnPct:0,profitFactor:null,drawdownPct:0,from:"",to:""}:mercuryValidation();
  const vv=venusValidation(),generatedAt=new Date().toISOString();
  const mercury:EngineSignal[]=[],venus:EngineSignal[]=[],observations:LegacyObservation[]=[];
  if(fresh && !MERCURY_SUSPENDED) {
    // Mercury = liquidity sweep + trend direction + FVG, nothing else.
    const sigs = latestSignals(symbols.map(s=>({symbol:s.symbol,sector:s.sector,bars:s.bars})),idx);
    for(const sig of sigs.slice(0,20)) {
      const parts={trend:40,rs:0,setup:30,volume:0,rr:20,liquidity:10,penalties:0,total:100};
      mercury.push({engine:"MERCURY",symbol:sig.symbol,sector:sig.sector,observedAt:generatedAt,approved:mv.passed,
        decision:{setup:"LIQUIDITY_SWEEP",stage:"CONFIRMED",orderType:"OPEN_ZONE",score:parts.total,
          close:sig.close,trigger:sig.entry,entryLow:sig.entry,entryHigh:sig.entry,stop:sig.stop,
          target1:sig.target1,target2:sig.target2,atr:sig.atr,date:sig.date,scoreParts:parts,reasons:sig.reasons}});
    }
    // Merge NEPSE Smart Money Scanner results (if a recent export exists).
    try {
      const spath=path.join(process.cwd(),"data","scanner_results.json");
      if(fs.existsSync(spath)) {
        const sr=JSON.parse(fs.readFileSync(spath,"utf8"));
        const gen=sr.generated_at?Date.parse(sr.generated_at):0;
        if(gen && Date.now()-gen <= 24*3600*1000) {
          const secMap=new Map(symbols.map(s=>[s.symbol,s.sector]));
          const seen=new Set(mercury.map(m=>m.symbol));
          for(const r of (sr.top||[]).slice(0,20)) {
            const sym=String(r.symbol||"");
            if(!sym || seen.has(sym)) continue;
            const risk=r.risk||{};
            const entry=Number(risk.entry??r.last_close??0);
            const stop=Number(risk.stop_loss??entry*0.95);
            const t1=Number(risk.target1??entry);
            const t2=Number(risk.target2??entry);
            const atr=Number(risk.atr??0);
            const score=Number(r.score??0);
            const sigLabel=String(r.signal||"WATCH");
            if(!entry) continue;
            seen.add(sym);
            mercury.push({engine:"MERCURY",symbol:sym,sector:secMap.get(sym)||"Unknown",observedAt:generatedAt,approved:mv.passed,
              decision:{setup:sigLabel as any,stage:"CONFIRMED",orderType:"OPEN_ZONE",score,
                close:Number(r.last_close??entry),trigger:entry,entryLow:entry,entryHigh:entry,stop,
                target1:t1,target2:t2,atr,date:dataDate||generatedAt.slice(0,10),
                scoreParts:{trend:0,rs:0,setup:0,volume:0,rr:0,liquidity:0,penalties:0,total:score},
                reasons:[`Smart Money Score ${score} (${sigLabel})`,
                  `RS ${((r.indicators||{}).relative_strength||{}).score ?? "n/a"}, Broker net ${((r.indicators||{}).broker_accumulation||{}).total_net_qty ?? "n/a"}`,
                  `EMA ${( (r.indicators||{}).trend||{}).direction ?? "n/a"}, Fib golden zone: ${((r.indicators||{}).fibonacci||{}).in_golden_zone ?? "n/a"}`]}});
          }
        }
      }
    } catch {}
  }
  for(const s of symbols) {
    const bars=s.bars.slice(-300),last=bars.at(-1)!;
    if(last.date!==dataDate)continue;
    const candles:OhlcvCandle[]=bars.slice(-60).map(b=>({tradeDate:b.date,open:b.o,high:b.h,low:b.l,close:b.c,volume:b.v}));
    const events=scanMercury(s.symbol,candles).filter(e=>e.status==="DETECTED").map(e=>e.type);
    const structure=analyzeVenus(s.symbol,candles).filter(e=>e.status==="DETECTED").map(e=>e.name);
    observations.push({symbol:s.symbol,sector:s.sector,close:last.c,date:last.date,events,structure});
    if(!fresh)continue;
    const points=indicatorPoints(s.bars),decision=evaluateVenus(s.bars,points,s.bars.length-1,market.get(last.date));
    if(decision)venus.push({engine:"VENUS",symbol:s.symbol,sector:s.sector,decision,observedAt:generatedAt,approved:vv.passed});
  }
  venus.sort((a,b)=>b.decision.score-a.decision.score||a.symbol.localeCompare(b.symbol));
  return {generatedAt,dataDate,completedThrough:cutoff,indexDate,universe:symbols.length,fresh,
    mercury:{validation:mv,signals:mercury},venus:{validation:vv,signals:venus.slice(0,20)},observations};
}
function refresh():Promise<EngineOverview> {
  if(!shared.__engineOverviewJob)shared.__engineOverviewJob=load().then(value=>{
    shared.__engineOverview={at:Date.now(),value};return value;
  }).finally(()=>{shared.__engineOverviewJob=undefined;});
  return shared.__engineOverviewJob;
}
export async function getEngineOverview():Promise<EngineOverview> {
  const cached=shared.__engineOverview;
  if(cached&&Date.now()-cached.at<300000)return cached.value;
  return refresh();
}

