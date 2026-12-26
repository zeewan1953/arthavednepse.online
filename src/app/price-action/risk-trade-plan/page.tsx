"use client";
import { useEffect, useState } from "react";
import PriceActionChart from "@/components/price-action/PriceActionChart";
import PriceActionTabs, { type Tab } from "@/components/price-action/PriceActionTabs";
import PriceActionScanner from "@/components/price-action/PriceActionScanner";
const TF = ["Daily","Weekly","Monthly"];
export default function RiskPage() {
  const [tf,setTf]=useState("Daily"); const [sym,setSym]=useState("NABIL"); const [d,setD]=useState<any>(null); const [l,setL]=useState(false); const [e,setE]=useState<string|null>(null);
  const [tab,setTab]=useState<Tab>("Dashboard");
  useEffect(()=>{let a=true;setL(true);setE(null);(async()=>{try{const r=await fetch(`/api/price-action/risk?symbol=${sym}&tf=${tf}`,{cache:"no-store",credentials:"include"});const j=await r.json();if(!a)return;if(!r.ok||j.s!=="ok")throw new Error(j.error||"No data");setD(j);}catch(x){if(!a)return;setE((x as Error).message);setD(null);}finally{if(a)setL(false);}})();return()=>{a=false;};},[tf,sym]);
  const fmt=(v:any)=>v==null?"—":(typeof v==="number"?v.toFixed(2):String(v));
  const kpis=d?[
    {l:"Entry",v:fmt(d.entry)},{l:"Stop Loss",v:fmt(d.stopLoss)},{l:"Risk/Share",v:fmt(d.riskPerShare)},
    {l:"Target 1",v:fmt(d.target1)},{l:"Target 2",v:fmt(d.target2)},{l:"Target 3",v:fmt(d.target3)},
    {l:"Risk/Reward",v:fmt(d.riskReward)},{l:"Position Size",v:String(d.positionSize)},
    {l:"Max Risk",v:fmt(d.maxRisk)},{l:"Bars",v:String(d.bars)},
  ]:[];
  return (<div className="mx-auto max-w-[1200px] px-3 py-4">
    <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="text-[18px] font-bold text-foreground">Risk & Trade Plan</h1><p className="text-[11px] text-muted">Price Action · Risk calculations (analysis only)</p></div>
      <div className="flex items-center gap-2">
        <select value={sym} onChange={e=>setSym(e.target.value)} className="h-8 rounded-md border border-border bg-background px-2 text-xs"><option>NABIL</option><option>ADBL</option><option>NICA</option><option>HDL</option></select>
        <div className="flex items-center gap-1 rounded-lg border border-border bg-surface p-0.5">{TF.map(t=><button key={t} onClick={()=>setTf(t)} className={`rounded-md px-3 py-1 text-[11px] font-semibold ${tf===t?"bg-primary text-white":"text-muted hover:text-foreground"}`}>{t}</button>)}</div>
      </div>
    </div>
    <PriceActionTabs active={tab} onChange={setTab} />
    {tab==="Dashboard"&&<>
    <div className="mb-3"><PriceActionChart symbol={sym} tf={tf} height={280} system="risk" /></div>
    {l&&<div className="py-6 text-center text-[12px] text-muted">Loading…</div>}
    {e&&<div className="py-4 text-center text-[12px] text-down">{e}</div>}
    {!l&&!e&&d&&<div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">{kpis.map(k=><div key={k.l} className="rounded-lg border border-border bg-surface px-3 py-2"><div className="text-[9px] font-bold uppercase tracking-wider text-muted">{k.l}</div><div className="text-[13px] font-bold tabular-nums text-foreground">{k.v}</div></div>)}</div>}
    </>}
    {tab==="Chart"&&<div className="mb-3"><PriceActionChart symbol={sym} tf={tf} height={420} system="risk" /></div>}
    {tab==="Scanner"&&<PriceActionScanner system="risk-trade-plan" tf={tf} />}
    {tab==="Signals"&&<div className="py-4 text-[12px] text-muted">Risk plan signals — see Scanner tab.</div>}
    {!l&&!e&&d&&<div className="mt-3 text-[10px] text-muted">{d.note}</div>}
  </div>);
}
