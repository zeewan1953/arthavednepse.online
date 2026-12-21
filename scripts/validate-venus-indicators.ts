import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { gunzipSync } from "node:zlib";
import { cleanBars, cleanIndexBars, marketStates } from "../src/lib/scanner2/entry";
import { simulatePortfolio, PAPER_RULES, type DayBars, type Signals } from "../src/lib/scanner2/portfolio";
import { indicatorPoints, evaluateVenus, VENUS_RULES_VERSION } from "../src/lib/venus/indicator";
import { completedSessionDate } from "../src/lib/scanner2/session";
import type { Bar } from "../src/lib/scanner2/types";

const file=path.join(os.tmpdir(),"axion-scanner-history-v1.json.gz");
if(!fs.existsSync(file))throw new Error("Generate the historical snapshot with npm run backtest:scanner first.");
const cached=JSON.parse(gunzipSync(fs.readFileSync(file)).toString()) as {
  cutoff:string;grouped:[string,{sector:string;bars:Bar[]}][];index:Bar[]
};
const index=cleanIndexBars(cached.index),market=marketStates(index),days:DayBars=new Map(),signals:Signals=new Map();
let barsCount=0;
for(const [symbol,s] of cached.grouped) {
  const bars=cleanBars(s.bars),points=indicatorPoints(bars);barsCount+=bars.length;
  for(let i=0;i<bars.length;i++) {
    const b=bars[i];if(b.date<"2012-01-01")continue;
    let day=days.get(b.date);if(!day){day=new Map();days.set(b.date,day);}day.set(symbol,b);
    const d=evaluateVenus(bars,points,i,market.get(b.date));
    if(d){const list=signals.get(b.date)??[];list.push({symbol,sector:s.sector,decision:d});signals.set(b.date,list);}
  }
}
for(const [date,list] of signals)signals.set(date,list.sort((a,b)=>b.decision.score-a.decision.score||a.symbol.localeCompare(b.symbol)).slice(0,20));
const dates=index.map(b=>b.date).filter(d=>d>="2012-01-01"&&d<=cached.cutoff);
const phase=(a:string,b:string)=>simulatePortfolio(dates.filter(d=>d>=a&&d<=b),days,signals);
const train=phase("2012-01-01","2019-12-31"),validation=phase("2020-01-01","2022-12-31");
const earlyPassed=[train,validation].every(x=>x.trades>=30&&x.portfolioReturnPct>0&&(x.profitFactor??0)>1);
const holdout=phase("2023-01-01",cached.cutoff);
const passed=earlyPassed&&holdout.trades>=30&&holdout.winPct>=70&&holdout.portfolioReturnPct>0&&(holdout.profitFactor??0)>1;
const report={rulesVersion:VENUS_RULES_VERSION,createdAt:new Date().toISOString(),cutoff:cached.cutoff,
  source:"Configured NEPSE chart daily OHLCV",symbols:cached.grouped.length,bars:barsCount,
  targetWinPct:70,earlyPassed,passed,train,validation,holdout,assumptions:{...PAPER_RULES,
  entry:"Next indexed session open within the signal entry zone; otherwise no fill.",
  exits:"Stop first if both levels touched, target after entry day, or 10 sessions.",
  limitations:"Daily bars cannot establish intraday fills. Current stock universe introduces survivorship bias. Corporate actions, queues and market impact are not modeled. Fees and slippage are estimates. The holdout is retrospective."}};
fs.mkdirSync("audit",{recursive:true});
fs.writeFileSync("audit/venus_indicator_validation.json",JSON.stringify(report,null,2));
fs.writeFileSync("src/lib/venus/indicator-validation.json",JSON.stringify(report,null,2)+"\n");
console.log(JSON.stringify({cutoff:cached.cutoff,cacheCurrent:cached.cutoff===completedSessionDate(),passed,earlyPassed,
  train:[train.trades,train.winPct,train.portfolioReturnPct,train.profitFactor],
  validation:[validation.trades,validation.winPct,validation.portfolioReturnPct,validation.profitFactor],
  holdout:[holdout.trades,holdout.winPct,holdout.portfolioReturnPct,holdout.profitFactor]},null,2));

