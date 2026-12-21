import type { Bar } from "../scanner2/types";

export type Config = {
  mode: "pullback" | "breakout";
  stopAtr: number;
  reward: number;
  maxBars: number;
  volumeRatio: number;
};
export const CONFIGS: Config[] = [
  { mode: "pullback", stopAtr: 1.5, reward: 0.75, maxBars: 10, volumeRatio: 0.9 },
  { mode: "pullback", stopAtr: 1.5, reward: 1, maxBars: 10, volumeRatio: 1 },
  { mode: "pullback", stopAtr: 2, reward: 1, maxBars: 15, volumeRatio: 1 },
  { mode: "breakout", stopAtr: 1.5, reward: 1, maxBars: 10, volumeRatio: 1.3 },
  { mode: "breakout", stopAtr: 2, reward: 1.25, maxBars: 15, volumeRatio: 1.5 },
];
export type Feature = { ema: number; sma50: number; sma200: number; atr: number; volRatio: number; high20: number; nearEma: boolean; turnover: number };
export type Signal = { date: string; price: number; atr: number; score: number; reasons: string[] };
export type Exit = { price: number; reason: "STOP" | "TARGET" | "TIME" };
export const COST = { roundTrip: 0.006, slip: 0.001 }; // research assumptions, not verified fees

export function validBar(b: Bar): boolean {
  return [b.o,b.h,b.l,b.c,b.v].every(Number.isFinite) && b.l > 0 && b.h >= Math.max(b.o,b.c) && b.l <= Math.min(b.o,b.c) && b.v >= 0;
}
export function features(bars: Bar[]): (Feature | null)[] {
  let sum50 = 0, sum200 = 0, vol = 0, tr = 0, turnover = 0, ema = 0;
  const trs: number[] = [];
  const out: (Feature | null)[] = [];
  for (let i=0;i<bars.length;i++) {
    const b=bars[i], prev=bars[i-1];
    if (!validBar(b) || (i>0 && b.date <= prev.date)) throw new Error("Invalid or unordered OHLCV");
    sum50+=b.c; sum200+=b.c; vol+=b.v; turnover+=b.c*b.v;
    if(i>=50) sum50-=bars[i-50].c;
    if(i>=200) sum200-=bars[i-200].c;
    if(i>=20) {vol-=bars[i-20].v; turnover-=bars[i-20].c*bars[i-20].v;}
    const range=prev?Math.max(b.h-b.l,Math.abs(b.h-prev.c),Math.abs(b.l-prev.c)):b.h-b.l;
    trs.push(range); tr+=range; if(i>=14) tr-=trs[i-14];
    ema=i===0?b.c:ema+(b.c-ema)*(2/21);
    if(i<200) {out.push(null); continue;}
    const prior=bars.slice(i-20,i);
    out.push({ema,sma50:sum50/50,sma200:sum200/200,atr:tr/14,
      volRatio:vol>b.v?(b.v/( (vol-b.v)/19)):0,
      high20:Math.max(...prior.map(x=>x.h)),
      nearEma:bars.slice(i-3,i).some((x,j)=>x.c <= (out[i-3+j]?.ema ?? x.c)),
      turnover:turnover/20});
  }
  return out;
}
export function indexGate(bars: Bar[]): Map<string, boolean> {
  const out=new Map<string,boolean>(); let sum=0;
  for(let i=0;i<bars.length;i++) {
    sum+=bars[i].c; if(i>=200) sum-=bars[i-200].c;
    out.set(bars[i].date,i>=199 && bars[i].c>sum/200);
  }
  return out;
}
// Mercury supplies volume confirmation, Venus supplies price structure, and
// the algorithm requires trend, liquidity and the market regime to agree.
export function signalAt(bars: Bar[], fs: (Feature|null)[], i: number, marketUp: boolean, cfg: Config): Signal | null {
  const f=fs[i], b=bars[i];
  if(!f || !marketUp || f.atr<=0 || f.turnover<1_000_000 || b.v<=0 ||
    b.c<=f.sma50 || f.sma50<=f.sma200 || f.volRatio<cfg.volumeRatio) return null;
  const location=(b.c-b.l)/Math.max(b.h-b.l,0.000001);
  if(location<0.65) return null;
  const structure=cfg.mode==="breakout" ? b.c>f.high20 : f.nearEma && b.c>f.ema && b.c>bars[i-1].h;
  if(!structure) return null;
  return {date:b.date,price:b.c,atr:f.atr,score:location+Math.min(f.volRatio,3)+Math.min((b.c/f.sma50-1)*10,2),
    reasons:["market above SMA200","stock above long-term moving averages","volume confirmation",cfg.mode]};
}
export function exitAt(bar: Bar, stop: number, target: number, age: number, maxBars: number): Exit | null {
  if(bar.v<=0) return null;
  if(bar.o<=stop) return {price:bar.o*(1-COST.slip),reason:"STOP"};
  if(bar.l<=stop) return {price:stop*(1-COST.slip),reason:"STOP"};
  if(bar.h>=target) return {price:target*(1-COST.slip),reason:"TARGET"};
  if(age>=maxBars) return {price:bar.c*(1-COST.slip),reason:"TIME"};
  return null;
}
export function entryLevels(open: number, sig: Signal, cfg: Config) {
  if(!Number.isFinite(open) || open<=0 || Math.abs(open-sig.price)>1.5*sig.atr) return null;
  const entry=open*(1+COST.slip), risk=cfg.stopAtr*sig.atr;
  if(entry-risk<=0) return null;
  return {entry,stop:entry-risk,target:entry+cfg.reward*risk};
}
