import { describe, it, expect, vi, beforeAll } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@libsql/client";
import { adjustAll, type CorporateAction } from "@/lib/backtest/corporateActions";

const hoisted = vi.hoisted(() => ({ dailyMap: new Map<string, any[]>() }));
vi.mock("@/lib/db", () => ({ getCandlesFromDb: async () => [], execute: async () => ({ rows: [] }), one: async () => null }));

const LAB = process.env.LAB === "1";
const ROOT = path.resolve(".");
const OUT = path.join(ROOT, "audit");
const fileUrl = (n: string) => `file:${path.join(ROOT, "data", n).replace(/\\/g, "/")}`;

function median(xs: number[]) { if (!xs.length) return 0; const s=[...xs].sort((a,b)=>a-b); const m=Math.floor(s.length/2); return s.length%2?s[m]:(s[m-1]+s[m])/2; }
function mean(xs: number[]) { return xs.length?xs.reduce((a,b)=>a+b,0)/xs.length:0; }

describe.skipIf(!LAB)("AXION research", () => {
  let dailyMap: Map<string, any[]>;
  let idx: any[];
  beforeAll(async () => {
    const db = createClient({ url: fileUrl("chart.db") });
    const symRows = await db.execute("SELECT symbol, instrument_type FROM symbols");
    const equity = new Set<string>();
    for (const r of symRows.rows) { const s=String(r.symbol); const t=r.instrument_type==null?"Equity":String(r.instrument_type); if (t==="Equity" && !/INDEX|SUBINDEX|^NEPSE$/i.test(s)) equity.add(s); }
    const rows = await db.execute("SELECT symbol, trade_date, open, high, low, close, volume FROM ohlcv_daily ORDER BY symbol, trade_date");
    const raw = new Map<string, any[]>();
    for (const r of rows.rows) { const s=String(r.symbol); if (!equity.has(s)) continue; if (!raw.has(s)) raw.set(s,[]); raw.get(s)!.push({tradeDate:String(r.trade_date),open:Number(r.open),high:Number(r.high),low:Number(r.low),close:Number(r.close),volume:Number(r.volume),turnover:Number(r.close)*Number(r.volume)}); }
    for (const [s,a] of raw) if (a.length<120) raw.delete(s);
    const hdb = createClient({ url: fileUrl("historical_market.db") });
    const ca = await hdb.execute("SELECT symbol, bonus, cash, book_closure_date FROM corporate_actions");
    await hdb.close();
    const cas: CorporateAction[] = ca.rows.map((r:any)=>({symbol:String(r.symbol),bonus:Number(r.bonus??0),cash:Number(r.cash??0),bookClosureDate:r.book_closure_date?String(r.book_closure_date):null}));
    const {adjusted}=adjustAll(raw as any,cas);
    dailyMap=new Map();
    for (const [s,a] of adjusted) if (a.length>=120) dailyMap.set(s,a.map((b:any)=>({...b,date:b.tradeDate})));
    const idxRows = await db.execute("SELECT trade_date, close FROM ohlcv_daily WHERE symbol='NEPSE' ORDER BY trade_date");
    idx = idxRows.rows.map((r:any)=>({date:String(r.trade_date),close:Number(r.close)}));
    await db.close();
  }, 600000);

  it("runs research", async () => {
    const COST=0.006;
    // H1: regime timing
    const sma200: number[] = [];
    const closes = idx.map((b:any)=>b.close);
    for (let i=0;i<idx.length;i++) sma200.push(i>=199?closes.slice(i-199,i+1).reduce((a:number,b:number)=>a+b,0)/200:NaN);
    let eq=100000, peak=100000, maxdd=0, inMkt=0;
    const curve:number[]=[];
    for (let i=1;i<idx.length;i++) {
      const bull = isFinite(sma200[i-1]) && closes[i-1] > sma200[i-1];
      if (bull) { eq *= closes[i]/closes[i-1]; inMkt++; }
      if (eq>peak) peak=eq; const dd=peak>0?(peak-eq)/peak*100:0; if (dd>maxdd) maxdd=dd;
      curve.push(eq);
    }
    const cagr = (Math.pow(eq/100000, 1/(idx.length/252))-1)*100;
    const bhRet = (closes[closes.length-1]/closes[0]-1)*100;
    let bhPeak=0,bhDD=0,bhEq=100000;
    for (const c of closes){ bhEq=closes[0]?100000*c/closes[0]:100000; if(bhEq>bhPeak)bhPeak=bhEq; const d=bhPeak>0?(bhPeak-bhEq)/bhPeak*100:0; if(d>bhDD)bhDD=d; }

    // H2/H3 forward returns
    function fwd(horizon:number, selector:(sym:string,bars:any[],i:number)=>boolean): number[] {
      const out:number[]=[];
      for (const [s,bars] of dailyMap) {
        for (let i=60;i<bars.length-horizon;i++) {
          if (!selector(s,bars,i)) continue;
          const ret=(bars[i+horizon].close/bars[i].close-1)*100 - COST*100;
          out.push(ret);
        }
      }
      return out;
    }
    // H2: top quintile by 6m momentum (approx: return over 126 bars)
    const h2sel=(s:string,bars:any[],i:number)=>{ if (i<126) return false; const mom=bars[i].close/bars[i-126].close-1; return mom>0.1; }; // simplified
    // H3: 55-day breakout
    const h3sel=(s:string,bars:any[],i:number)=>{ if (i<55) return false; const hi=Math.max(...bars.slice(i-55,i).map((b:any)=>b.high)); return bars[i].close>hi && bars[i].volume>1.5* (bars.slice(i-20,i).reduce((a:number,b:any)=>a+b.volume,0)/20); };
    const allSel=()=>true;

    const report = (name:string, sel:any) => {
      const horizons=[5,10,20,40];
      const lines:string[]=[];
      for (const h of horizons) {
        const r=fwd(h,sel);
        // bootstrap CI for mean
        const boots:number[]=[];
        for (let b=0;b<300;b++){let s=0;for(let i=0;i<r.length;i++)s+=r[Math.floor(Math.random()*r.length)];boots.push(s/r.length);}
        boots.sort((a,b)=>a-b);
        lines.push(`${h}d: N=${r.length} mean=${mean(r).toFixed(3)} median=${median(r).toFixed(3)} hit=${(r.filter(x=>x>0).length/r.length*100).toFixed(1)}% CI=[${boots[Math.floor(boots.length*0.025)].toFixed(3)},${boots[Math.floor(boots.length*0.975)].toFixed(3)}]`);
      }
      return lines;
    };

    const md:string[]=[];
    md.push("# AXION Hypotheses Results — 2026-12-20");
    md.push("");
    md.push("## H1 Index regime timing");
    md.push(`Final equity: ${eq.toFixed(2)}, CAGR: ${cagr.toFixed(2)}%, maxDD: ${maxdd.toFixed(2)}%, time in market: ${(inMkt/(idx.length-1)*100).toFixed(1)}%.`);
    md.push(`Buy&hold NEPSE: ${(bhRet).toFixed(2)}%, maxDD ${bhDD.toFixed(2)}%.`);
    md.push("");
    md.push("## H2 Momentum (simplified 6m, top quintile proxy)");
    md.push(...report("H2",h2sel));
    md.push("");
    md.push("## H3 55-day breakout + volume");
    md.push(...report("H3",h3sel));
    md.push("");
    md.push("## Baselines");
    md.push("Random entry and Mercury not recomputed here; see DAILY_DIAGNOSTIC and MTF results.");

    fs.mkdirSync(OUT,{recursive:true});
    fs.writeFileSync(path.join(OUT,"HYPOTHESES_RESULTS_2026-12-20.md"),md.join("\n"));
    expect(true).toBe(true);
  }, 1800000);
});
