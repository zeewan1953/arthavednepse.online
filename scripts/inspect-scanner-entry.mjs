import Database from "better-sqlite3";
import {cleanBars,entryFeatures,evaluateEntry,marketStates} from "../src/lib/scanner2/entry.ts";
const db=new Database("data/chart.db",{readonly:true,fileMustExist:true});
const bar=r=>({date:r.trade_date,o:r.open,h:r.high,l:r.low,c:r.close,v:r.volume??0});
const idx=cleanBars(db.prepare("SELECT * FROM ohlcv_daily WHERE symbol='NEPSE' ORDER BY trade_date").all().map(bar));
const market=marketStates(idx),symbols=db.prepare("SELECT symbol,sector FROM symbols WHERE instrument_type='Equity'").all();
const q=db.prepare("SELECT trade_date,open,high,low,close,volume FROM ohlcv_daily WHERE symbol=? ORDER BY trade_date");
let count=0,watch=0,valid=0;const picks=[];
for(const s of symbols) {
  const bars=cleanBars(q.all(s.symbol).map(bar)).slice(-300);
  if(bars.length<220)continue;valid++;
  const f=entryFeatures(bars),i=bars.length-1,d=evaluateEntry(bars,f,i,market.get(bars[i].date));
  if(d){if(d.stage==="WATCH")watch++;else count++;picks.push({symbol:s.symbol,sector:s.sector,...d});}
}
console.log({symbols:symbols.length,valid,indexLast:idx.at(-1)?.date,confirmed:count,watch,picks:picks.sort((a,b)=>b.score-a.score).slice(0,5)});
db.close();
