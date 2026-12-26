"use client";
import { useEffect, useState } from "react";
import PriceActionTabs, { type Tab } from "@/components/price-action/PriceActionTabs";
import PriceActionScanner from "@/components/price-action/PriceActionScanner";
export default function MtfScannerPage() {
  const [d,setD]=useState<any>(null); const [l,setL]=useState(false); const [e,setE]=useState<string|null>(null);
  const [tab,setTab]=useState<Tab>("Dashboard");
  useEffect(()=>{let a=true;setL(true);setE(null);(async()=>{try{const r=await fetch(`/api/price-action/mtf`,{cache:"no-store",credentials:"include"});const j=await r.json();if(!a)return;if(!r.ok||j.s!=="ok")throw new Error(j.error||"No data");setD(j);}catch(x){if(!a)return;setE((x as Error).message);setD(null);}finally{if(a)setL(false);}})();return()=>{a=false;};},[]);
  return (<div className="mx-auto max-w-[1200px] px-3 py-4">
    <div className="mb-3"><h1 className="text-[18px] font-bold text-foreground">MTF & Scanner</h1><p className="text-[11px] text-muted">Price Action · Multi-timeframe alignment</p></div>
    <PriceActionTabs active={tab} onChange={setTab} />
    {tab==="Dashboard"&&<>
    {l&&<div className="py-6 text-center text-[12px] text-muted">Loading…</div>}
    {e&&<div className="py-4 text-center text-[12px] text-down">{e}</div>}
    {!l&&!e&&d&&(<>
      <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
        <div className="rounded-lg border border-border bg-surface px-3 py-2"><div className="text-[9px] font-bold uppercase tracking-wider text-muted">Scanned</div><div className="text-[13px] font-bold tabular-nums text-foreground">{d.scanned}</div></div>
        <div className="rounded-lg border border-border bg-surface px-3 py-2"><div className="text-[9px] font-bold uppercase tracking-wider text-muted">Eligible</div><div className="text-[13px] font-bold tabular-nums text-foreground">{d.totalEligible}</div></div>
        <div className="rounded-lg border border-border bg-surface px-3 py-2"><div className="text-[9px] font-bold uppercase tracking-wider text-muted">Aligned</div><div className="text-[13px] font-bold tabular-nums text-foreground">{d.aligned}</div></div>
      </div>
      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full border-collapse text-xs">
          <thead><tr className="border-b border-border bg-surface-2/40">
            <th className="px-2 py-2 text-left text-[10px] font-bold uppercase text-muted">Symbol</th>
            <th className="px-2 py-2 text-left text-[10px] font-bold uppercase text-muted">Daily</th>
            <th className="px-2 py-2 text-left text-[10px] font-bold uppercase text-muted">Weekly</th>
            <th className="px-2 py-2 text-left text-[10px] font-bold uppercase text-muted">Monthly</th>
            <th className="px-2 py-2 text-left text-[10px] font-bold uppercase text-muted">Aligned</th>
          </tr></thead>
          <tbody>{(d.rows||[]).map((r:any,i:number)=><tr key={i} className="border-b border-border/50"><td className="px-2 py-1.5 font-semibold text-foreground">{r.symbol}</td><td className="px-2 py-1.5">{r.daily}</td><td className="px-2 py-1.5">{r.weekly}</td><td className="px-2 py-1.5">{r.monthly}</td><td className="px-2 py-1.5">{r.aligned}</td></tr>)}</tbody>
        </table>
      </div>
    </>)}
    </>}
    {tab==="Scanner"&&<PriceActionScanner system="mtf-scanner" tf="Daily" />}
  </div>);
}
