import type { Bar, RankedPick, ScanConfig } from "./types";
import { DEFAULT_CONFIG } from "./types";
import { universeFilter, type UniverseMeta } from "./universe";
import { classifyRegime } from "./regime";
import { cleanBars, cleanIndexBars, entryFeatures, evaluateEntry, marketStates, marketAsOf, type EntryDecision } from "./entry";

export type SymbolInput={symbol:string;sector:string;bars:Bar[];meta:UniverseMeta};
export type ScanOutput={runId:string;timestamp:number;universeSize:number;excluded:{symbol:string;reasons:string[]}[];
  regime:ReturnType<typeof classifyRegime>;allScores:{symbol:string;sector:string;total:number;setup:string|null}[];
  diagnostics:{indexBars:number;indexDate:string|null;matched:number;trendReady:number;latestStockDate:string|null};top20:RankedPick[];watchlist:{symbol:string;sector:string;decision:EntryDecision}[]};
export function runScan(symbols:SymbolInput[],indexBars:Bar[],cfg:ScanConfig=DEFAULT_CONFIG):ScanOutput {
  const idx=cleanIndexBars(indexBars),market=marketStates(idx);
  const excluded:ScanOutput["excluded"]=[],allScores:ScanOutput["allScores"]=[];
  const picks:RankedPick[]=[],watchlist:ScanOutput["watchlist"]=[];
  const clean:SymbolInput[]=[];
  for(const s of symbols) {
    const bars=cleanBars(s.bars).slice(-300);
    const check=universeFilter(s.symbol,bars,{...s.meta,minTurnover:Math.max(cfg.MIN_TURNOVER,s.meta.minTurnover),minPrice:Math.max(cfg.MIN_PRICE,s.meta.minPrice)});
    if(!check.pass){excluded.push({symbol:s.symbol,reasons:check.reasons});continue;}
    clean.push({...s,bars});
  }
  const regime=classifyRegime(idx,clean.map(s=>s.bars));
  const current=market.get(idx[idx.length-1]?.date);
  if(current)regime.type=current.state;
  const diagnostics={indexBars:idx.length,indexDate:idx.at(-1)?.date??null,matched:0,trendReady:0,latestStockDate:null as string|null};
  for(const s of clean) {
    const i=s.bars.length-1,b=s.bars[i],f=entryFeatures(s.bars);
    if(!diagnostics.latestStockDate || b.date>diagnostics.latestStockDate)diagnostics.latestStockDate=b.date;
    if(marketAsOf(market,b.date))diagnostics.matched++;
    const z=f[i]; if(z && b.c>z.sma50 && z.sma50>z.sma200 && z.slope50>0)diagnostics.trendReady++;
    const d=b.date===idx.at(-1)?.date?evaluateEntry(s.bars,f,i,marketAsOf(market,b.date)):null;
    if(!d){allScores.push({symbol:s.symbol,sector:s.sector,total:0,setup:null});continue;}
    allScores.push({symbol:s.symbol,sector:s.sector,total:d.score,setup:d.setup});
    if(d.score<cfg.MIN_SCORE)continue;
    if(d.stage==="WATCH"){watchlist.push({symbol:s.symbol,sector:s.sector,decision:d});continue;}
    picks.push({symbol:s.symbol,sector:s.sector,setup:d.setup,secondarySetups:[],score:d.scoreParts,
      triggerPrice:d.trigger,invalidationPrice:d.stop!,stopPrice:d.stop!,target1:d.target1!,target2:d.target2!,
      orderType:d.orderType,entryLow:d.entryLow!,entryHigh:d.entryHigh!,lastClose:d.close,signalDate:d.date,stage:d.stage,reasons:d.reasons});
  }
  picks.sort((a,b)=>b.score.total-a.score.total || a.symbol.localeCompare(b.symbol));
  const counts=new Map<string,number>(),top20:RankedPick[]=[];
  for(const p of picks) {
    const key=/^(unknown|)$/i.test(p.sector)?p.symbol:p.sector;
    if((counts.get(key)??0)>=cfg.MAX_PER_SECTOR)continue;
    counts.set(key,(counts.get(key)??0)+1);top20.push(p);if(top20.length>=20)break;
  }
  watchlist.sort((a,b)=>b.decision.score-a.decision.score);
  return {runId:"scan-"+Date.now(),timestamp:Date.now(),universeSize:symbols.length,excluded,regime,allScores,diagnostics,top20,watchlist:watchlist.slice(0,20)};
}
