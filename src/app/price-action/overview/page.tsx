"use client";
import { useEffect, useState } from "react";
import PriceActionTabs, { type Tab } from "@/components/price-action/PriceActionTabs";
import PriceActionScanner from "@/components/price-action/PriceActionScanner";
const TF = ["Daily","Weekly","Monthly"];
export default function OverviewPage() {
  const [tf,setTf]=useState("Daily"); const [d,setD]=useState<any>(null); const [l,setL]=useState(false); const [e,setE]=useState<string|null>(null);
  const [tab,setTab]=useState<Tab>("Dashboard");
  useEffect(()=>{let a=true;setL(true);setE(null);(async()=>{try{const r=await fetch(`/api/price-action/overview?tf=${tf}`,{cache:"no-store",credentials:"include"});const j=await r.json();if(!a)return;if(!r.ok||j.s!=="ok")throw new Error(j.error||"No data");setD(j);}catch(x){if(!a)return;setE((x as Error).message);setD(null);}finally{if(a)setL(false);}})();return()=>{a=false;};},[tf]);
  return (<div className="mx-auto max-w-[1200px] px-3 py-4">
    <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="text-[18px] font-bold text-foreground">Overview</h1><p className="text-[11px] text-muted">Price Action · Market summary</p></div>
      <div className="flex items-center gap-1 rounded-lg border border-border bg-surface p-0.5">{TF.map(t=><button key={t} onClick={()=>setTf(t)} className={`rounded-md px-3 py-1 text-[11px] font-semibold ${tf===t?"bg-primary text-white":"text-muted hover:text-foreground"}`}>{t}</button>)}</div>
    </div>
    <PriceActionTabs active={tab} onChange={setTab} />
    {tab==="Dashboard"&&<>
    {l&&<div className="py-6 text-center text-[12px] text-muted">Loading…</div>}
    {e&&<div className="py-4 text-center text-[12px] text-down">{e}</div>}
    {!l&&!e&&d&&(<>
      <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded-lg border border-border bg-surface px-3 py-2"><div className="text-[9px] font-bold uppercase tracking-wider text-muted">Eligible</div><div className="text-[13px] font-bold tabular-nums text-foreground">{d.totalEligible}</div></div>
        <div className="rounded-lg border border-border bg-surface px-3 py-2"><div className="text-[9px] font-bold uppercase tracking-wider text-muted">Scanned</div><div className="text-[13px] font-bold tabular-nums text-foreground">{d.scanned}</div></div>
        <div className="rounded-lg border border-border bg-surface px-3 py-2"><div className="text-[9px] font-bold uppercase tracking-wider text-muted">Bullish</div><div className="text-[13px] font-bold tabular-nums text-foreground">{d.bullish}</div></div>
        <div className="rounded-lg border border-border bg-surface px-3 py-2"><div className="text-[9px] font-bold uppercase tracking-wider text-muted">Bearish</div><div className="text-[13px] font-bold tabular-nums text-foreground">{d.bearish}</div></div>
        <div className="rounded-lg border border-border bg-surface px-3 py-2"><div className="text-[9px] font-bold uppercase tracking-wider text-muted">Neutral</div><div className="text-[13px] font-bold tabular-nums text-foreground">{d.neutral}</div></div>
        <div className="rounded-lg border border-border bg-surface px-3 py-2"><div className="text-[9px] font-bold uppercase tracking-wider text-muted">Strong Setups</div><div className="text-[13px] font-bold tabular-nums text-foreground">{d.strongSetups}</div></div>
      </div>
      <div className="rounded-lg border border-border bg-surface p-3">
        <div className="mb-2 text-[11px] font-bold text-foreground">Top Stocks</div>
        {(d.top||[]).map((x:any,i:number)=><div key={i} className="flex justify-between text-xs py-1 border-b border-border/40"><span>{x.symbol}</span><span>{x.bias} ({x.score})</span></div>)}
      </div>
    </>)}
    </>}
    {tab==="Scanner"&&<PriceActionScanner system="overview" tf={tf} />}
  </div>);
}
