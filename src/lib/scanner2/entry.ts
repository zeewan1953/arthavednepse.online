import type { Bar } from "./types";

export const SCANNER_RULES_VERSION="axion-entry-2026-12-v2";
export type MarketState="BULL"|"NEUTRAL"|"BEAR";
export type EntryFeature={atr:number;ema21:number;sma50:number;sma200:number;slope50:number;priorHigh:number;priorLow:number;baseDepth:number;touches:number;
  volRatio:number;turnover:number;rs60:number;nearEma:boolean;recentLow3:number};
export type EntryDecision={setup:"BASE_BREAKOUT"|"TREND_PULLBACK"|"SUPPORT_RETEST";orderType?:"OPEN_ZONE"|"LIMIT";stage:"CONFIRMED"|"WATCH";score:number;
  close:number;trigger:number;entryLow:number|null;entryHigh:number|null;stop:number|null;target1:number|null;target2:number|null;
  atr:number;date:string;scoreParts:import("./types").ScoreBreakdown;reasons:string[]};

export function cleanBars(input:Bar[]):Bar[] {
  const byDate=new Map<string,Bar>();
  for(const b of input) if(/^\d{4}-\d{2}-\d{2}$/.test(b.date) && [b.o,b.h,b.l,b.c,b.v].every(Number.isFinite)
    && b.l>0 && b.h>=Math.max(b.o,b.c) && b.l<=Math.min(b.o,b.c) && b.v>=0) byDate.set(b.date,b);
  return [...byDate.values()].sort((a,b)=>a.date.localeCompare(b.date));
}
// Index regime uses closes only. Some index feeds omit open/high/low.
export function cleanIndexBars(input:Bar[]):Bar[] {
  const byDate=new Map<string,Bar>();
  for(const b of input) if(/^\d{4}-\d{2}-\d{2}$/.test(b.date)&&Number.isFinite(b.c)&&b.c>0)byDate.set(b.date,b);
  return [...byDate.values()].sort((a,b)=>a.date.localeCompare(b.date));
}
export function marketAsOf(states:ReturnType<typeof marketStates>,date:string) {
  const exact=states.get(date);if(exact)return exact;
  for(let n=1;n<=5;n++) {
    const d=new Date(Date.parse(date+"T00:00:00Z")-n*86400000).toISOString().slice(0,10);
    const value=states.get(d);if(value)return value;
  }
  return undefined;
}
export function marketStates(bars:Bar[]) {
  const out=new Map<string,{state:MarketState;return60:number}>(); let s50=0,s200=0;
  const m50:number[]=[];
  for(let i=0;i<bars.length;i++) {
    const c=bars[i].c;s50+=c;s200+=c;
    if(i>=50)s50-=bars[i-50].c;if(i>=200)s200-=bars[i-200].c;
    m50.push(s50/Math.min(i+1,50));
    if(i<209)continue;
    const slope=m50[i]-m50[i-10],state:MarketState=c<s200/200 && slope<0?"BEAR":c>s200/200 && slope>0?"BULL":"NEUTRAL";
    out.set(bars[i].date,{state,return60:c/bars[i-60].c-1});
  }
  return out;
}
export function entryFeatures(bars:Bar[]):(EntryFeature|null)[] {
  let s50=0,s200=0,tr=0,ema=0;const trs:number[]=[],m50:number[]=[],emas:number[]=[],out:(EntryFeature|null)[]=[];
  for(let i=0;i<bars.length;i++) {
    const b=bars[i],p=bars[i-1]; s50+=b.c;s200+=b.c;
    if(i>=50)s50-=bars[i-50].c;if(i>=200)s200-=bars[i-200].c;
    m50.push(s50/Math.min(i+1,50));ema=i?ema+(b.c-ema)*2/22:b.c;emas.push(ema);
    const range=p?Math.max(b.h-b.l,Math.abs(b.h-p.c),Math.abs(b.l-p.c)):b.h-b.l;
    trs.push(range);tr+=range;if(i>=14)tr-=trs[i-14];
    if(i<199){out.push(null);continue;}
    let high=-Infinity,low=Infinity,baseLow=Infinity,vol=0,to=0;
    for(let j=i-20;j<i;j++){high=Math.max(high,bars[j].h);baseLow=Math.min(baseLow,bars[j].l);vol+=bars[j].v;to+=bars[j].c*bars[j].v;}
    for(let j=i-5;j<=i;j++)low=Math.min(low,bars[j].l);
    let recentLow3=Infinity;for(let j=i-2;j<=i;j++)recentLow3=Math.min(recentLow3,bars[j].l);
    let touches=0;for(let j=i-20;j<i;j++)if(high-bars[j].h<=Math.max(high*0.01,tr/14*0.5))touches++;
    let near=false;for(let j=i-3;j<i;j++)if(Math.abs(bars[j].l-emas[j])<=0.6*tr/14)near=true;
    out.push({atr:tr/14,ema21:ema,sma50:m50[i],sma200:s200/200,slope50:m50[i]-m50[i-10],
      priorHigh:high,priorLow:low,recentLow3,baseDepth:(high-baseLow)/high,touches,volRatio:vol>0?b.v/(vol/20):0,turnover:to/20,rs60:b.c/bars[i-60].c-1,nearEma:near});
  }
  return out;
}
export function eligibleAt(bars:Bar[],i:number):boolean {
  if(i<199 || bars[i].c<10)return false;
  const recent=bars.slice(i-29,i+1);
  if(recent.filter(b=>b.v>0).length<24)return false;
  const turnover=recent.map(b=>b.turnover??b.c*b.v).sort((a,b)=>a-b);
  return (turnover[14]+turnover[15])/2>=500000;
}
export type EntryPolicy={id:string;mode:"both"|"pullback"|"breakout"|"support";strongPull:boolean;tightStop:boolean;targetR:number;target2R:number};
export const ENTRY_POLICIES:EntryPolicy[]=[
  {id:"baseline",mode:"both",strongPull:false,tightStop:false,targetR:1.5,target2R:2.5},
  {id:"rebound_1r",mode:"pullback",strongPull:true,tightStop:true,targetR:1,target2R:2},
  {id:"rebound_075r",mode:"pullback",strongPull:true,tightStop:true,targetR:0.75,target2R:1.5},
  {id:"rebound_125r",mode:"pullback",strongPull:true,tightStop:true,targetR:1.25,target2R:2.25},
  {id:"breakout_1r",mode:"breakout",strongPull:false,tightStop:false,targetR:1,target2R:2},
  {id:"breakout_075r",mode:"breakout",strongPull:false,tightStop:false,targetR:0.75,target2R:1.5},
  {id:"support_1r",mode:"support",strongPull:false,tightStop:true,targetR:1,target2R:2},
  {id:"support_15r",mode:"support",strongPull:false,tightStop:true,targetR:1.5,target2R:2.5},
  {id:"support_2r",mode:"support",strongPull:false,tightStop:true,targetR:2,target2R:3},
];
export const DEFAULT_ENTRY_POLICY=ENTRY_POLICIES[0];
// A close-confirmed setup becomes eligible only within its stated next-session entry zone.
export function evaluateEntry(bars:Bar[],fs:(EntryFeature|null)[],i:number,market:{state:MarketState;return60:number}|undefined,policy:EntryPolicy=DEFAULT_ENTRY_POLICY):EntryDecision|null {
  const f=fs[i],b=bars[i],p=bars[i-1];
  if(!f||!p||!market||market.state==="BEAR"||f.atr<=0||f.turnover<1_000_000||b.v<=0 ||
     b.c<=f.sma50||f.sma50<=f.sma200||f.slope50<=0||(b.c-f.sma50)/f.atr>5) return null;
  if(!eligibleAt(bars,i))return null;
  const clv=(b.c-b.l)/Math.max(b.h-b.l,1e-9),rs=f.rs60-market.return60;
  const nearPivot=(f.priorHigh-b.c)/f.atr;
  const baseOk=f.baseDepth<=0.12 && f.touches>=2;
  const breakout=policy.mode!=="pullback" && policy.mode!=="support" && baseOk && b.c>=f.priorHigh && b.c-f.priorHigh<=0.5*f.atr && f.volRatio>=1.3 && clv>=0.65 && b.c>b.o;
  const pull=policy.mode!=="breakout" && policy.mode!=="support" && f.nearEma && b.c>f.ema21 && b.c>p.c && b.c>b.o && b.c-f.ema21<=f.atr && f.volRatio>=0.8 && clv>=0.55 &&
    (!policy.strongPull || (b.c>p.h && f.volRatio>=1 && clv>=0.70 && b.c-f.ema21<=0.75*f.atr));
  const support=policy.mode==="support" && f.nearEma && b.l<=f.ema21+0.25*f.atr &&
    b.c>=f.ema21-0.25*f.atr && b.c<=f.ema21+0.6*f.atr && b.c>b.o && clv>=0.60 && f.volRatio>=0.8;
  const watch=policy.mode!=="support" && policy.mode!=="pullback" && baseOk && !breakout&&!pull && nearPivot>0 && nearPivot<=0.75;
  if(!breakout&&!pull&&!support&&!watch)return null;
  const setup=breakout||watch?"BASE_BREAKOUT":support?"SUPPORT_RETEST":"TREND_PULLBACK",stage=watch?"WATCH":"CONFIRMED";
  const scoreParts={trend:20,rs:Math.round(Math.max(0,Math.min(20,10+rs*100))),
    setup:stage==="CONFIRMED"?25:15,volume:Math.round(Math.min(15,Math.max(0,(f.volRatio-0.5)*15))),
    rr:8,liquidity:Math.round(Math.min(10,f.turnover/1_000_000)),penalties:market.state==="NEUTRAL"?-3:0,total:0};
  scoreParts.total=Math.min(100,scoreParts.trend+scoreParts.rs+scoreParts.setup+scoreParts.volume+scoreParts.rr+scoreParts.liquidity+scoreParts.penalties);
  const score=scoreParts.total;
  if(score<70)return null;
  if(watch)return {setup,stage,score,close:b.c,trigger:f.priorHigh,entryLow:null,entryHigh:null,stop:null,target1:null,target2:null,
    atr:f.atr,date:b.date,scoreParts,reasons:["Within 0.75 ATR of prior 20-session high","Breakout not confirmed"]};
  if(support) {
    const high=Math.min(b.c,f.ema21+0.10*f.atr),low=high-0.5*f.atr;
    const stop=Math.min(f.recentLow3-0.25*f.atr,high-f.atr),risk=high-stop;
    const target1=Math.min(f.priorHigh-0.10*f.atr,high+policy.targetR*risk);
    if(stop<=0||risk/high<0.01||risk/high>0.08||target1<high+risk)return null;
    return {setup,stage,orderType:"LIMIT",score,close:b.c,trigger:high,entryLow:low,entryHigh:high,stop,
      target1,target2:high+policy.target2R*risk,atr:f.atr,date:b.date,scoreParts,
      reasons:["Support rebound near EMA21","Next-session limit entry, subject to fill"]};
  }
  const low=breakout?Math.max(f.priorHigh,b.c-0.25*f.atr):b.c-0.25*f.atr;
  const high=b.c+0.25*f.atr;
  const stop=policy.tightStop&&!breakout
    ?Math.min(f.recentLow3-0.20*f.atr,b.c-f.atr)
    :Math.min(f.priorLow-0.25*f.atr,b.c-1.25*f.atr);
  const risk=high-stop,pct=risk/high*100;
  if(stop<=0||pct<1||pct>8)return null;
  return {setup,stage,orderType:"OPEN_ZONE",score,close:b.c,trigger:breakout?f.priorHigh:b.c,entryLow:low,entryHigh:high,stop,
    target1:high+policy.targetR*risk,target2:high+policy.target2R*risk,atr:f.atr,date:b.date,scoreParts,
    reasons:[breakout?"Close above prior high with volume":"Confirmed rebound near EMA21","Trend and market filters passed"]};
}
