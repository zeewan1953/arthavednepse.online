"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { PaperOverview, PaperTrade, PaperPosition } from "@/lib/engines/types";

const num=(n:number)=>n.toLocaleString("en-US",{maximumFractionDigits:2});
const money=(n:number)=>"Rs "+num(n);
const pnl=(n:number)=>(n>=0?"+":"−")+money(Math.abs(n));
const stamp=(s?:string)=>s?new Date(s).toLocaleString("en-GB",{timeZone:"Asia/Kathmandu"} )+" NPT":"Unavailable";
const panel="rounded-2xl border border-white/10 bg-slate-950/65 p-4 text-slate-100 shadow-lg shadow-black/15";
function TradeDetail({trade:t}:{trade:PaperTrade}) {
  return <details className="rounded-lg border border-white/10 bg-white/[0.035] p-2 text-xs">
    <summary className="cursor-pointer font-semibold">{t.symbol} · BUY {t.opened} → SELL {t.closed}
      <span className={" float-right "+(t.net>=0?"text-emerald-300":"text-rose-300")}>{pnl(t.net)}</span></summary>
    <div className="mt-2 space-y-1 text-slate-300">
      <p>Signal observed {stamp(t.observedAt)} · Session {t.signalDate??"—"}</p>
      <p>Setup {t.setup.replaceAll("_"," ")} · Quantity {t.quantity??"—"}</p>
      <p>Buy {t.entry==null?"—":money(t.entry)} · Sell {t.exit==null?"—":money(t.exit)} · Fees {t.fees==null?"—":money(t.fees)}</p>
      <p>Exit reason {t.reason.replaceAll("_"," ")}</p>
      {t.reasons?.map(r=><p key={r}>· {r}</p>)}
      <Link href={"/stock/"+encodeURIComponent(t.symbol)} className="inline-block text-cyan-300 underline">Open stock chart</Link>
    </div>
  </details>;
}
function PositionDetail({position:p}:{position:PaperPosition}) {
  return <details className="rounded-lg border border-white/10 bg-white/[0.035] p-2 text-xs">
    <summary className="cursor-pointer font-semibold">{p.symbol} · {p.quantity} shares · {p.opened}</summary>
    <div className="mt-2 space-y-1 text-slate-300"><p>Entry {money(p.entry)} · Mark {money(p.mark)} · Stop {money(p.stop)} · Target {money(p.target)}</p>
      <p>Signal observed {stamp(p.observedAt)} · Session {p.signalDate??"—"}</p>
      <p>Unrealized P&amp;L {pnl((p.mark-p.entry)*p.quantity)} before exit costs</p>
      {p.reasons?.map(r=><p key={r}>· {r}</p>)}
      <Link href={"/stock/"+encodeURIComponent(p.symbol)} className="inline-block text-cyan-300 underline">Open stock chart</Link>
    </div>
  </details>;
}
export default function EnginePaperPanel() {
  const [data,setData]=useState<PaperOverview|null>(null),[error,setError]=useState(false),[loading,setLoading]=useState(false);
  const [sort,setSort]=useState<"date"|"symbol"|"pnl">("date");
  const load=useCallback(async()=>{
    setLoading(true);
    try {
      const r=await fetch("/api/engines/paper",{cache:"no-store"});if(!r.ok)throw new Error();
      setData(await r.json() as PaperOverview);setError(false);
    } catch {setError(true);} finally {setLoading(false);}
  },[]);
  useEffect(()=>{void load();const t=setInterval(()=>{if(document.visibilityState==="visible")void load();},300000);return ()=>clearInterval(t);},[load]);
  const books=useMemo(()=>data?.books.map(b=>({...b,trades:[...b.trades].sort((a,c)=>
    sort==="symbol"?a.symbol.localeCompare(c.symbol):sort==="pnl"?c.net-a.net:c.closed.localeCompare(a.closed))}))??[],[data,sort]);
  return <section className="mx-auto max-w-[1200px] space-y-3 px-4 pt-6 text-slate-100">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div><p className="text-[10px] font-bold tracking-widest text-cyan-300">AUTOMATED SIMULATION</p>
        <h2 className="text-xl font-bold">Engine paper trading</h2></div>
      <button onClick={()=>void load()} disabled={loading} className="rounded-lg border border-white/15 bg-slate-950/65 px-3 py-2 text-xs">{loading?"Refreshing…":"Refresh"}</button>
    </div>
    <p className="text-xs text-slate-400">Separate virtual books. Only historically approved signals can open positions. Daily bars estimate fills and cannot establish intraday execution times.</p>
    {error&&<p role="status" className="text-sm text-amber-300">Paper records are temporarily unavailable. Please retry.</p>}
    {data&&<p className="text-xs text-slate-400">{data.message}{data.lastDate?" · Session "+data.lastDate:""}</p>}
    {books.length===0&&data?.available&&<div className={panel}>Waiting for the first completed session.</div>}
    {books.length>0&&<div className="flex justify-end"><select value={sort} onChange={e=>setSort(e.target.value as typeof sort)} aria-label="Sort paper trades"
      className="rounded-lg border border-white/15 bg-slate-900 px-2 py-1 text-xs"><option value="date">Date</option><option value="symbol">Symbol</option><option value="pnl">P&amp;L</option></select></div>}
    <div className="grid gap-3 lg:grid-cols-2">{books.map(b=>{
      const s=b.summary;
      const realized=b.trades.reduce((n,t)=>n+t.net,0);
      return <article key={b.engine} className={panel}>
        <h3 className="font-bold text-cyan-300">{b.engine} paper book</h3>
        {s&&<div className="my-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[["Equity",money(s.endingEquity)],["Return",num(s.portfolioReturnPct)+"%"],["Win rate",s.trades?num(s.winPct)+"%":"—"],["Realized P&L",pnl(realized)]].map(([k,v])=>
            <div key={k} className="rounded-lg bg-white/5 p-2"><div className="text-[10px] text-slate-400">{k}</div><div className="text-sm font-semibold">{v}</div></div>)}
        </div>}
        <div className="text-xs text-slate-400">{b.positions.length} open · {b.trades.length} closed{s?.halted?" · Drawdown halt active":""}</div>
        {b.positions.length>0&&<><h4 className="mb-2 mt-3 text-sm font-semibold">Open positions</h4><div className="space-y-2">{b.positions.map(p=><PositionDetail key={p.symbol+"-"+p.opened} position={p}/>)}</div></>}
        <h4 className="mb-2 mt-3 text-sm font-semibold">Trade history</h4>
        {b.trades.length?<div className="space-y-2">{b.trades.map((t,i)=><TradeDetail key={t.symbol+"-"+t.opened+"-"+i} trade={t}/>)}</div>:
          <p className="text-xs text-slate-400">No closed trades yet.</p>}
      </article>;
    })}</div>
    <div className="border-b border-white/10 pb-3 text-sm font-semibold">Manual paper account</div>
  </section>;
}

