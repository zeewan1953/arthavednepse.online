import type { Bar } from "../scanner2/types";
import { COST, entryLevels, exitAt, type Config, type Signal } from "./engine";

export type Position = {symbol:string; quantity:number; entry:number; stop:number; target:number; opened:string; age:number};
export type Closed = {symbol:string; opened:string; closed:string; quantity:number; net:number; reason:string};
export type Candidate = {symbol:string; signal:Signal};
export type Ledger = {version:1; cash:number; lastDate:string|null; pending:Candidate[]; positions:Position[]; trades:Closed[];
  peakEquity:number; lastEquity:number; halted:boolean};
export const INITIAL_CASH=1_000_000;
export function newLedger():Ledger {return {version:1,cash:INITIAL_CASH,lastDate:null,pending:[],positions:[],trades:[],
  peakEquity:INITIAL_CASH,lastEquity:INITIAL_CASH,halted:false};}

// Orders use only the opening price and prior-session signals. Exits are
// processed afterwards so intraday proceeds cannot fund an opening order.
export function advanceLedger(state:Ledger,date:string,bars:Record<string,Bar>,signals:Candidate[],cfg:Config):Ledger {
  if(state.lastDate && date<=state.lastDate) return state;
  const s:Ledger=structuredClone(state);
  const equity=(at:"open"|"close")=>s.cash+s.positions.reduce((a,p)=>{
    const b=bars[p.symbol]; return a+(b?(at==="open"?b.o:b.c):p.entry)*p.quantity;
  },0);
  const openEquity=equity("open");
  const peak=s.peakEquity??INITIAL_CASH, prior=s.lastEquity??INITIAL_CASH;
  if(openEquity<=peak*0.90) s.halted=true;
  const dailyPause=openEquity<=prior*0.98;
  const pending=[...s.pending].sort((a,b)=>b.signal.score-a.signal.score || a.symbol.localeCompare(b.symbol));
  if(!s.halted && !dailyPause) for(const c of pending) {
    if(s.positions.length>=5 || s.positions.some(p=>p.symbol===c.symbol)) continue;
    const b=bars[c.symbol]; if(!b || b.v<=0 || c.signal.date>=date) continue;
    const lv=entryLevels(b.o,c.signal,cfg); if(!lv) continue;
    const eq=equity("open"), risk=lv.entry-lv.stop;
    const qty=Math.floor(Math.min(eq*0.005/risk,eq*0.10/lv.entry,s.cash/(lv.entry*(1+COST.roundTrip/2))));
    if(qty<1) continue;
    s.cash-=qty*lv.entry*(1+COST.roundTrip/2);
    s.positions.push({symbol:c.symbol,quantity:qty,entry:lv.entry,stop:lv.stop,target:lv.target,opened:date,age:0});
  }
  s.positions=s.positions.filter(p=>{
    const b=bars[p.symbol]; if(!b) return true;
    p.age++;
    const ex=exitAt(b,p.stop,p.target,p.age,cfg.maxBars); if(!ex) return true;
    const fee=p.entry*p.quantity*COST.roundTrip;
    const net=(ex.price-p.entry)*p.quantity-fee;
    s.cash+=ex.price*p.quantity-fee/2;
    s.trades.push({symbol:p.symbol,opened:p.opened,closed:date,quantity:p.quantity,net,reason:ex.reason});
    return false;
  });
  s.lastEquity=equity("close");
  s.peakEquity=Math.max(peak,s.lastEquity);
  if(s.lastEquity<=s.peakEquity*0.90) s.halted=true;
  s.pending=s.halted?[]:signals.filter(c=>c.signal.date===date);
  s.lastDate=date;
  return s;
}
