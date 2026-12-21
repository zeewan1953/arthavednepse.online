import { describe, expect, it } from "vitest";
import { cleanBars, cleanIndexBars, entryFeatures, evaluateEntry, marketAsOf, marketStates, ENTRY_POLICIES, type EntryDecision } from "../src/lib/scanner2/entry";
import { simulatePortfolio, type Candidate, type DayBars, type Signals } from "../src/lib/scanner2/portfolio";
import type { Bar } from "../src/lib/scanner2/types";

const history=():Bar[]=>Array.from({length:230},(_,i)=>{
  const o=100+i*0.1,c=o+0.2;
  return {date:new Date(Date.UTC(2024,0,1+i)).toISOString().slice(0,10),o,h:c+0.2,l:o-0.2,c,v:100000};
});
function fixture() {
  const bars=history(),i=bars.length-1;
  bars[i]={...bars[i],o:123,h:125,l:122.5,c:124.7,v:200000};
  const f=entryFeatures(bars);
  f[i]={atr:1,ema21:120,sma50:121,sma200:110,slope50:1,priorHigh:124.3,priorLow:120,
    recentLow3:122,baseDepth:0.08,touches:3,volRatio:2,turnover:10000000,rs60:0.03,nearEma:false};
  return {bars,f,i,market:{state:"NEUTRAL" as const,return60:0}};
}
describe("causal scanner",()=>{
  it("keeps prior feature values unchanged when future bars are appended",()=>{
    const b=history(),prefix=b.slice(0,220);
    expect(entryFeatures(b).slice(0,220)).toEqual(entryFeatures(prefix));
    expect([...marketStates(b)].slice(0,11)).toEqual([...marketStates(prefix)]);
  });
  it("uses the prior resistance and limits extension",()=>{
    const {bars,f,i,market}=fixture();
    const d=evaluateEntry(bars,f,i,market)!;
    expect(d.setup).toBe("BASE_BREAKOUT");
    expect(d.trigger).toBe(124.3);
    expect(d.entryHigh!).toBeLessThan(bars[i].c+0.3);
    expect(d.stop!).toBeLessThan(d.entryLow!);
    expect(d.target1!).toBeGreaterThan(d.entryHigh!);
    f[i]!.priorHigh=120;
    expect(evaluateEntry(bars,f,i,market)).toBeNull();
  });
  it("keeps an unconfirmed pivot in watch and rejects a bearish market",()=>{
    const {bars,f,i,market}=fixture();f[i]!.priorHigh=125.2;
    const d=evaluateEntry(bars,f,i,market)!;
    expect(d.stage).toBe("WATCH");expect(d.entryHigh).toBeNull();
    expect(evaluateEntry(bars,f,i,{state:"BEAR",return60:0})).toBeNull();
  });
  it("accepts close-only index rows and rejects invalid equity candles",()=>{
    const b=history()[0],bad={...b,o:0,h:0,l:0};
    expect(cleanBars([bad])).toHaveLength(0);
    expect(cleanIndexBars([bad])).toHaveLength(1);
    const states=marketStates(history());
    expect(marketAsOf(states,"2020-01-01")).toBeUndefined();
  });
  it("requires an explicit support policy for limit entries",()=>{
    const {bars,f,i,market}=fixture();
    f[i]={...f[i]!,ema21:124.6,nearEma:true,priorHigh:130,recentLow3:122.8};
    bars[i]={...bars[i],o:124,h:125,l:123.9,c:124.7};
    const d=evaluateEntry(bars,f,i,market,ENTRY_POLICIES.find(p=>p.id==="support_15r")!);
    expect(d?.setup).toBe("SUPPORT_RETEST");expect(d?.orderType).toBe("LIMIT");
    expect(d!.entryHigh!).toBeLessThanOrEqual(bars[i].c);
  });
});
const decision=(date:string,limit=false):EntryDecision=>({setup:"BASE_BREAKOUT",stage:"CONFIRMED",
  orderType:limit?"LIMIT":"OPEN_ZONE",score:90,close:100,trigger:100,entryLow:99,entryHigh:101,
  stop:95,target1:110,target2:115,atr:1,date,reasons:[],
  scoreParts:{trend:20,rs:10,setup:25,volume:10,rr:8,liquidity:10,penalties:0,total:83}});
const bar=(date:string,o:number,h:number,l:number,c:number):Bar=>({date,o,h,l,c,v:10000});
describe("paper portfolio",()=>{
  it("fills only after the signal and assumes the stop first on an ambiguous bar",()=>{
    const ds=["2024-01-01","2024-01-02","2024-01-03"];
    const bars:DayBars=new Map([[ds[0],new Map([["A",bar(ds[0],100,101,99,100)]])],
      [ds[1],new Map([["A",bar(ds[1],100,112,94,101)]])]]);
    const signals:Signals=new Map([[ds[0],[{symbol:"A",sector:"S",decision:decision(ds[0])}]]]);
    const p=simulatePortfolio(ds,bars,signals,{openBook:true});
    expect(p.trades).toBe(1);expect(p.wins).toBe(0);expect(p.recentTrades?.[0].reason).toBe("STOP");
    expect(p.recentTrades?.[0].opened).toBe(ds[1]);expect(p.portfolioReturnPct).toBeLessThan(0);
  });
  it("does not reallocate unfilled limit orders using the future low",()=>{
    const ds=["2024-01-01","2024-01-02"],day=new Map<string,Bar>(),c:Candidate[]=[];
    for(let i=0;i<6;i++){
      const symbol="S"+i;c.push({symbol,sector:symbol,decision:decision(ds[0],true)});
      day.set(symbol,i<5?bar(ds[1],105,106,104,105):bar(ds[1],100,102,99,101));
    }
    const p=simulatePortfolio(ds,new Map([[ds[1],day]]),new Map([[ds[0],c]]),{openBook:true});
    expect(p.openPositions).toHaveLength(0);expect(p.cash).toBe(1000000);
  });
});
