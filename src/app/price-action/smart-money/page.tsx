"use client";
import { useEffect, useState } from "react";
import PriceActionChart from "@/components/price-action/PriceActionChart";
import PriceActionTabs, { type Tab } from "@/components/price-action/PriceActionTabs";
import PriceActionScanner from "@/components/price-action/PriceActionScanner";
const TF = ["Daily","Weekly","Monthly"];
export default function SmartMoneyPage() {
  const [tf,setTf]=useState("Daily"); const [sym,setSym]=useState("NABIL"); const [d,setD]=useState<any>(null); const [l,setL]=useState(false); const [e,setE]=useState<string|null>(null);
  const [tab,setTab]=useState<Tab>("Dashboard");
  useEffect(()=>{let a=true;setL(true);setE(null);(async()=>{try{const r=await fetch(`/api/price-action/smart-money?symbol=${sym}&tf=${tf}`,{cache:"no-store",credentials:"include"});const j=await r.json();if(!a)return;if(!r.ok||j.s!=="ok")throw new Error(j.error||"No data");setD(j);}catch(x){if(!a)return;setE((x as Error).message);setD(null);}finally{if(a)setL(false);}})();return()=>{a=false;};},[tf,sym]);
  const fmt=(v:any)=>v==null?"—":(typeof v==="number"?v.toFixed(2):String(v));
  return (<div className="mx-auto max-w-[1200px] px-3 py-4">
    <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="text-[18px] font-bold text-foreground">Smart Money</h1><p className="text-[11px] text-muted">Price Action · FVG, OB, Liquidity</p></div>
      <div className="flex items-center gap-2">
        <select value={sym} onChange={e=>setSym(e.target.value)} className="h-8 rounded-md border border-border bg-background px-2 text-xs"><option>NABIL</option><option>ADBL</option><option>NICA</option><option>HDL</option></select>
        <div className="flex items-center gap-1 rounded-lg border border-border bg-surface p-0.5">{TF.map(t=><button key={t} onClick={()=>setTf(t)} className={`rounded-md px-3 py-1 text-[11px] font-semibold ${tf===t?"bg-primary text-white":"text-muted hover:text-foreground"}`}>{t}</button>)}</div>
      </div>
    </div>
    <PriceActionTabs active={tab} onChange={setTab} />
    {tab==="Dashboard"&&<>
    <div className="mb-3"><PriceActionChart symbol={sym} tf={tf} height={280} system="smart-money" /></div>
    {l&&<div className="py-6 text-center text-[12px] text-muted">Loading…</div>}
    {e&&<div className="py-4 text-center text-[12px] text-down">{e}</div>}
    {!l&&!e&&d&&(<>
      <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded-lg border border-border bg-surface px-3 py-2"><div className="text-[9px] font-bold uppercase tracking-wider text-muted">Bars</div><div className="text-[13px] font-bold tabular-nums text-foreground">{d.bars}</div></div>
        <div className="rounded-lg border border-border bg-surface px-3 py-2"><div className="text-[9px] font-bold uppercase tracking-wider text-muted">Liquidity Sweep</div><div className="text-[13px] font-bold text-foreground">{d.liquiditySweep}</div></div>
        <div className="rounded-lg border border-border bg-surface px-3 py-2"><div className="text-[9px] font-bold uppercase tracking-wider text-muted">Last Swing High</div><div className="text-[13px] font-bold tabular-nums text-foreground">{fmt(d.lastSwingHigh)}</div></div>
        <div className="rounded-lg border border-border bg-surface px-3 py-2"><div className="text-[9px] font-bold uppercase tracking-wider text-muted">Last Swing Low</div><div className="text-[13px] font-bold tabular-nums text-foreground">{fmt(d.lastSwingLow)}</div></div>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="rounded-lg border border-border bg-surface p-3">
          <div className="mb-2 text-[11px] font-bold text-foreground">Recent FVGs</div>
          {(d.fvgs||[]).map((x:any,i:number)=><div key={i} className="text-xs py-1 border-b border-border/40">{x.type} {x.low}-{x.high} (size {x.size})</div>)}
          {(!d.fvgs||d.fvgs.length===0)&&<div className="text-xs text-muted">None</div>}
        </div>
        <div className="rounded-lg border border-border bg-surface p-3">
          <div className="mb-2 text-[11px] font-bold text-foreground">Order Blocks</div>
          {(d.orderBlocks||[]).map((x:any,i:number)=><div key={i} className="text-xs py-1 border-b border-border/40">{x.type} {x.low}-{x.high}</div>)}
          {(!d.orderBlocks||d.orderBlocks.length===0)&&<div className="text-xs text-muted">None</div>}
        </div>
      </div>
    </>)}
    </>}
    {tab==="Chart"&&<div className="mb-3"><PriceActionChart symbol={sym} tf={tf} height={420} system="smart-money" /></div>}
    {tab==="Scanner"&&<PriceActionScanner system="smart-money" tf={tf} />}
    {tab==="Signals"&&<div className="py-4 text-[12px] text-muted">Smart money signals — see Scanner tab.</div>}
  </div>);
}
