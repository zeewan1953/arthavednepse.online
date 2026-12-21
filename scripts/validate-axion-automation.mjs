import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { CONFIGS, COST, features, indexGate, signalAt, entryLevels, exitAt, validBar } from "../src/lib/axion-automation/engine.ts";

const db=new Database(path.resolve("data/chart.db"),{readonly:true,fileMustExist:true});
const toBar=r=>({date:r.trade_date,o:r.open,h:r.high,l:r.low,c:r.close,v:r.volume??0});
const index=db.prepare("SELECT * FROM ohlcv_daily WHERE symbol='NEPSE' ORDER BY trade_date").all().map(toBar).filter(validBar);
const market=indexGate(index);
const dates=index.filter(b=>b.date>="2012-01-01").map(b=>b.date);
const cuts=[dates[Math.floor(dates.length*.6)],dates[Math.floor(dates.length*.8)]];
const symbols=db.prepare("SELECT symbol FROM symbols WHERE instrument_type='Equity' ORDER BY symbol").all();
const query=db.prepare("SELECT trade_date,open,high,low,close,volume FROM ohlcv_daily WHERE symbol=? ORDER BY trade_date");
const all=CONFIGS.map(()=>[]);
let skipped=0;
for(const {symbol} of symbols) {
  const bars=query.all(symbol).map(toBar);
  if(bars.length<230 || bars.some((b,i)=>!validBar(b)||(i>0&&b.date<=bars[i-1].date))) {skipped++;continue;}
  const f=features(bars);
  for(let k=0;k<CONFIGS.length;k++) {
    const cfg=CONFIGS[k];
    for(let i=200;i<bars.length-1;i++) {
      const sig=signalAt(bars,f,i,market.get(bars[i].date)===true,cfg);
      if(!sig || bars[i].date<"2012-01-01" || bars[i+1].v<=0) continue;
      const lv=entryLevels(bars[i+1].o,sig,cfg); if(!lv) continue;
      let result=null,j=i+1;
      for(;j<bars.length && j<=i+cfg.maxBars;j++) {
        result=exitAt(bars[j],lv.stop,lv.target,j-i,cfg.maxBars);
        if(result) break;
      }
      if(!result || j>=bars.length) continue;
      const pnl=(result.price-lv.entry)-lv.entry*COST.roundTrip;
      const segment=bars[i].date<cuts[0]?0:bars[i].date<cuts[1]?1:2;
      const end=segment===0?cuts[0]:segment===1?cuts[1]:"9999";
      if(bars[j].date<end) all[k].push({symbol,signal:bars[i].date,exit:bars[j].date,segment,pnl,r:pnl/(lv.entry-lv.stop)});
      i=j;
    }
  }
}
function metrics(ts) {
  const n=ts.length,w=ts.filter(t=>t.pnl>0).length;
  const gains=ts.reduce((s,t)=>s+Math.max(0,t.r),0), losses=-ts.reduce((s,t)=>s+Math.min(0,t.r),0);
  let eq=1,peak=1,dd=0;
  for(const t of [...ts].sort((a,b)=>a.exit.localeCompare(b.exit)||a.symbol.localeCompare(b.symbol))) {
    eq*=1+0.005*t.r; peak=Math.max(peak,eq); dd=Math.max(dd,(peak-eq)/peak);
  }
  const p=n?w/n:0,z=1.96,den=1+z*z/Math.max(n,1);
  const lower=n?(p+z*z/(2*n)-z*Math.sqrt(p*(1-p)/n+z*z/(4*n*n)))/den:0;
  return {n,w,winPct:+(p*100).toFixed(2),wilsonLowerPct:+(lower*100).toFixed(2),profitFactor:losses?+(gains/losses).toFixed(3):null,maxDrawdownPct:+(dd*100).toFixed(2),meanR:n?+((gains-losses)/n).toFixed(3):0};
}
const development=all.map((ts,i)=>({config:i,train:metrics(ts.filter(t=>t.segment===0)),validation:metrics(ts.filter(t=>t.segment===1))}));
const eligible=development.filter(x=>x.validation.n>=100 && x.validation.profitFactor!==null && x.validation.profitFactor>1);
eligible.sort((a,b)=>b.validation.meanR-a.validation.meanR || b.validation.n-a.validation.n);
const chosen=eligible[0]?.config ?? null;
// Only the selected configuration is evaluated on the final holdout.
const holdout=chosen===null?null:metrics(all[chosen].filter(t=>t.segment===2));
const pass=!!holdout && holdout.n>=150 && holdout.winPct>=70 && (holdout.profitFactor??0)>=1.3 && holdout.maxDrawdownPct<=20;
const report={generatedAt:new Date().toISOString(),source:"local chart.db raw daily OHLCV, current equity universe",symbols:symbols.length,skipped,cuts,cost:COST,development,chosen,config:chosen===null?null:CONFIGS[chosen],holdout,pass,
 limitations:["Survivorship and corporate actions are not fully accounted for","Per-symbol non-overlapping trades; drawdown is sequential fixed-risk approximation, not a capital-constrained portfolio","Daily OHLC cannot establish intraday order; stop wins ties","No guarantee of future accuracy"]};
fs.mkdirSync("audit",{recursive:true});
fs.writeFileSync("audit/axion_automation_validation.json",JSON.stringify(report,null,2));
console.log(JSON.stringify({cuts,development,chosen,holdout,pass},null,2));
db.close();
