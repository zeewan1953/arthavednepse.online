import type { Bar } from "./types";
import type { EntryDecision } from "./entry";

export const PAPER_RULES={initial:1_000_000, feePerSide:0.003,slippage:0.001,maxPositions:5,
  positionFraction:0.10,riskFraction:0.005,maxHold:10,drawdownHalt:0.10,dailyPause:0.02} as const;
export type Candidate={symbol:string;sector:string;decision:EntryDecision;observedAt?:string};
export type Position={symbol:string;setup:string;quantity:number;entry:number;stop:number;target:number;opened:string;age:number;mark:number;signalDate?:string;observedAt?:string;reasons?:string[]};
export type Trade={symbol:string;setup:string;opened:string;closed:string;net:number;reason:string;quantity?:number;entry?:number;exit?:number;fees?:number;signalDate?:string;observedAt?:string;reasons?:string[]};
export type DayBars=Map<string,Map<string,Bar>>;
export type Signals=Map<string,Candidate[]>;
export type PortfolioResult={from:string;to:string;portfolioReturnPct:number;winPct:number;profitFactor:number|null;
  maxDrawdownPct:number;trades:number;wins:number;endingEquity:number;halted:boolean;forcedExits:number;
  haltedOn:string|null;lastTradeDate:string|null;openPositions?:Position[];recentTrades?:Trade[];cash?:number;pending?:number;allTrades?:Trade[];
  bySetup:Record<string,{trades:number;wins:number;net:number}>};

// Signals are keyed by the session in which the close was observed.
export function simulatePortfolio(dates:string[],bars:DayBars,signals:Signals,options:{openBook?:boolean}={}):PortfolioResult {
  const r=PAPER_RULES, positions:Position[]=[], closed:Trade[]=[];
  let cash:number=r.initial,peak=cash,previous=cash,maxDD=0,halted=false,forcedExits=0,haltedOn:string|null=null;
  const equity=(day:Map<string,Bar>|undefined,at:"open"|"close")=>cash+positions.reduce((sum,p)=>{
    const b=day?.get(p.symbol);return sum+p.quantity*(b?(at==="open"?b.o:b.c):p.mark);
  },0);
  const close=(p:Position,date:string,raw:number,reason:string)=>{
    const price=raw*(1-r.slippage), proceeds=price*p.quantity;
    const entryCost=p.entry*p.quantity*(1+r.feePerSide),net=proceeds*(1-r.feePerSide)-entryCost;
    cash+=proceeds*(1-r.feePerSide);closed.push({symbol:p.symbol,setup:p.setup,opened:p.opened,closed:date,net,reason,quantity:p.quantity,
      entry:p.entry,exit:price,fees:p.entry*p.quantity*r.feePerSide+proceeds*r.feePerSide,
      signalDate:p.signalDate,observedAt:p.observedAt,reasons:p.reasons});
  };
  for(let i=0;i<dates.length;i++) {
    const date=dates[i],day=bars.get(date),openEq=equity(day,"open");
    if(!halted&&openEq<=peak*(1-r.drawdownHalt)){halted=true;haltedOn=date;}
    const pause=openEq<=previous*(1-r.dailyPause);
    const pending=i?(signals.get(dates[i-1])??[]):[];
    // Reserve slots and cash at the open. Unfilled limits cannot fund later orders.
    const orders:{candidate:Candidate;quantity:number;entry:number}[]=[];
    let available=cash;
    if(!halted&&!pause)for(const c of pending) {
      if(positions.length+orders.length>=r.maxPositions)break;
      if(positions.some(p=>p.symbol===c.symbol))continue;
      const b=day?.get(c.symbol),d=c.decision;
      if(c.observedAt&&Date.parse(c.observedAt)>Date.parse(date+"T11:00:00+05:45"))continue;
      if(!b||b.v<=0||d.stage!=="CONFIRMED"||d.entryLow==null||d.entryHigh==null||d.stop==null||d.target1==null)continue;
      let entry:number,reserve:number;
      if(d.orderType==="LIMIT") {
        if(b.o<d.entryLow)continue;
        entry=Math.min(d.entryHigh,b.o*(1+r.slippage));reserve=d.entryHigh;
      } else {
        entry=b.o*(1+r.slippage);reserve=entry;
        if(entry<d.entryLow||entry>d.entryHigh)continue;
      }
      if(entry<=d.stop||entry>=d.target1)continue;
      const quantity=Math.floor(Math.min(openEq*r.riskFraction/(reserve-d.stop),openEq*r.positionFraction/reserve,available/(reserve*(1+r.feePerSide))));
      if(quantity<1)continue;
      available-=quantity*reserve*(1+r.feePerSide);orders.push({candidate:c,quantity,entry});
    }
    for(const order of orders) {
      const {candidate:c,quantity,entry}=order,b=day!.get(c.symbol)!,d=c.decision;
      if(d.orderType==="LIMIT"&&b.l>d.entryHigh!)continue;
      cash-=quantity*entry*(1+r.feePerSide);
      positions.push({symbol:c.symbol,setup:d.setup,quantity,entry,stop:d.stop!,target:d.target1!,opened:date,age:0,mark:b.o,signalDate:d.date,observedAt:c.observedAt,reasons:d.reasons});
    }
    for(let j=positions.length-1;j>=0;j--) {
      const p=positions[j],b=day?.get(p.symbol);
      if(!b||b.v<=0)continue;
      p.age++;p.mark=b.c;
      // When both levels are touched, assume the stop filled first.
      let price:number|null=null,reason="";
      if(b.o<=p.stop){price=b.o;reason="STOP_GAP";}
      else if(b.l<=p.stop){price=p.stop;reason="STOP";}
      else if(b.h>=p.target && p.opened!==date){price=p.target;reason="TARGET";}
      else if(p.age>=r.maxHold){price=b.c;reason="TIME";}
      if(price!==null){close(p,date,price,reason);positions.splice(j,1);}
    }
    const eq=equity(day,"close");peak=Math.max(peak,eq);maxDD=Math.max(maxDD,(peak-eq)/peak*100);
    previous=eq;if(!halted&&eq<=peak*(1-r.drawdownHalt)){halted=true;haltedOn=date;}
  }
  const last=dates.at(-1)??"";
  if(!options.openBook)for(const p of positions){close(p,last,p.mark,"END_MARK");forcedExits++;}
  const finalEquity=options.openBook?cash+positions.reduce((sum,p)=>sum+p.mark*p.quantity,0):cash;
  maxDD=Math.max(maxDD,(peak-finalEquity)/peak*100);
  const wins=closed.filter(t=>t.net>0),grossWin=wins.reduce((a,t)=>a+t.net,0);
  const grossLoss=-closed.filter(t=>t.net<0).reduce((a,t)=>a+t.net,0);
  const bySetup:PortfolioResult["bySetup"]={};
  for(const t of closed){const s=bySetup[t.setup]??={trades:0,wins:0,net:0};s.trades++;s.wins+=Number(t.net>0);s.net+=t.net;}
  return {from:dates[0]??"",to:last,portfolioReturnPct:(finalEquity/r.initial-1)*100,winPct:closed.length?wins.length/closed.length*100:0,
    profitFactor:grossLoss>0?grossWin/grossLoss:null,maxDrawdownPct:maxDD,trades:closed.length,wins:wins.length,
    endingEquity:finalEquity,halted,forcedExits,haltedOn,lastTradeDate:closed.at(-1)?.closed??null,bySetup,
    ...(options.openBook?{openPositions:positions,recentTrades:closed.slice(-20).reverse(),allTrades:closed.slice().reverse(),cash,pending:signals.get(last)?.length??0}:{})};
}
