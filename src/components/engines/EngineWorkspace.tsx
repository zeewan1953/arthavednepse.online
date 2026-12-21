"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import type { EngineName, EngineOverview, EngineSignal, ValidationSummary } from "@/lib/engines/types";
import { useEngineOverview } from "./useEngineOverview";

const number=(n:number)=>n.toLocaleString("en-US",{maximumFractionDigits:2});
const percent=(n:number)=>number(n)+"%";
const title=(s:string)=>s.replaceAll("_"," ");
const panel="rounded-2xl border border-white/10 bg-slate-950/65 p-4 text-slate-100 shadow-lg shadow-black/15";
function Validation({value:v}:{value:ValidationSummary}) {
  return <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl bg-white/5 p-3 sm:grid-cols-4">
    {[["Holdout win rate",v.trades?percent(v.winPct):"—"],["Return",v.trades?percent(v.returnPct):"—"],
      ["Trades",number(v.trades)],["Max drawdown",v.trades?percent(v.drawdownPct):"—"]].map(([k,n])=>
      <div key={k}><div className="text-[10px] text-slate-400">{k}</div><div className="text-sm font-semibold tabular-nums">{n}</div></div>)}
    <div className="col-span-full text-[11px] text-slate-400">{v.from} – {v.to} · {v.passed?"Historical thresholds met":"Historical thresholds not met"}</div>
  </div>;
}
function SignalRow({signal:s}:{signal:EngineSignal}) {
  const d=s.decision;
  return <details className="group rounded-xl border border-white/10 bg-white/[0.035]">
    <summary className="flex cursor-pointer list-none items-center justify-between gap-2 p-3">
      <div className="min-w-0"><div className="font-bold text-white">{s.symbol} <span className="text-[10px] font-medium text-slate-400">· {s.sector}</span></div>
        <div className="mt-1 text-xs text-slate-300">{title(d.setup)} · close {number(d.close)}</div></div>
      <div className="text-right"><span className={s.approved?"text-emerald-300":"text-amber-300"}>{s.approved?"Approved":"Research"}</span>
        <div className="text-[11px] text-slate-400">Score {d.score} · <span className="group-open:hidden">Details</span><span className="hidden group-open:inline">Close</span></div></div>
    </summary>
    <div className="space-y-2 border-t border-white/10 p-3 text-xs text-slate-300">
      <div>Entry zone {d.entryLow==null?"—":number(d.entryLow)} – {d.entryHigh==null?"—":number(d.entryHigh)} · Stop {d.stop==null?"—":number(d.stop)} · Target {d.target1==null?"—":number(d.target1)}</div>
            <div>Session {d.date} · Observed {new Date(s.observedAt).toLocaleString("en-GB",{timeZone:"Asia/Kathmandu"})} NPT</div>
      <Link href={"/stock/"+encodeURIComponent(s.symbol)} className="text-cyan-300 underline">Open stock chart</Link>
    </div>
  </details>;
}
function SignalPanel({engine,data,compact=false}:{engine:EngineName;data:EngineOverview;compact?:boolean}) {
  const [sort,setSort]=useState<"score"|"symbol"|"price">("score"),[all,setAll]=useState(false);
  const e=data[engine==="MERCURY"?"mercury":"venus"];
  const signals=useMemo(()=>[...e.signals].sort((a,b)=>sort==="symbol"?a.symbol.localeCompare(b.symbol):
    sort==="price"?b.decision.close-a.decision.close:b.decision.score-a.decision.score),[e.signals,sort]);
  const mercury=engine==="MERCURY";
  return <section className={panel}>
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div><div className={"text-[10px] font-bold tracking-widest "+(mercury?"text-cyan-300":"text-violet-300")}>SIGNAL ENGINE</div>
        <h2 className="text-xl font-bold">{engine}</h2>
        <p className="mt-1 text-xs text-slate-400">{mercury?"Signal engine":"Signal engine"}</p></div>
      {compact&&<Link href={mercury?"/mercury":"/venus"} className="rounded-lg border border-white/15 px-3 py-1.5 text-xs text-cyan-300">Open engine</Link>}
    </div>
    <div className="my-3 flex items-center justify-between gap-2">
      <h3 className="text-sm font-semibold">Current setups <span className="text-slate-400">({signals.length})</span></h3>
      <select aria-label={"Sort "+engine+" setups"} value={sort} onChange={e=>setSort(e.target.value as typeof sort)}
        className="rounded-lg border border-white/15 bg-slate-900 px-2 py-1 text-xs">
        <option value="score">Score</option><option value="symbol">Symbol</option><option value="price">Price</option>
      </select>
    </div>
    {!data.fresh&&<p className="text-sm text-amber-300">Waiting for matching recent stock and index data.</p>}
    {data.fresh&&signals.length===0&&(
      <div className="space-y-2">
        <p className="text-sm text-slate-400">Recent observations ({data.observations.length})</p>
        <div className="space-y-1 max-h-64 overflow-auto">
          {data.observations.slice(0,20).map(o=>(
            <div key={o.symbol} className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-slate-300">
              <span className="font-bold text-white">{o.symbol}</span> · close {number(o.close)} · {o.events.length ? o.events.join(", ") : "no events"} {o.structure.length ? "· " + o.structure.join(", ") : ""}
            </div>
          ))}
        </div>
      </div>
    )}
    <div className="space-y-2">{(compact&&!all?signals.slice(0,4):signals).map(s=><SignalRow key={s.symbol} signal={s}/>)}</div>
    {compact&&signals.length>4&&<button onClick={()=>setAll(!all)} className="mt-3 text-xs text-cyan-300">{all?"Show fewer":"Show all setups"}</button>}
    {!e.validation.passed&&<p className="mt-3 text-xs text-amber-300">Research only. Setups are excluded from automated paper orders.</p>}
  </section>;
}
export default function EngineWorkspace({view}:{view:"EARTH"|EngineName}) {
  const {data,loading,error,load}=useEngineOverview();
  return <main className="mx-auto max-w-7xl space-y-4 p-3 sm:p-6 text-slate-100">
    <header className="flex flex-wrap items-center justify-between gap-2">
      <div><p className="text-[10px] font-bold tracking-widest text-cyan-300">ARTHAVED NEPSE · INTELLIGENCE</p>
        <h1 className="text-2xl font-extrabold">{view==="EARTH"?"Earth Engine":view==="MERCURY"?"Mercury Engine":"Venus Engine"}</h1>
        {data&&<p className="text-xs text-slate-400">Completed session {data.dataDate??"unavailable"} · {data.universe} symbols</p>}</div>
      <button onClick={()=>void load()} disabled={loading} className="rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs disabled:opacity-50">{loading?"Refreshing…":"Refresh"}</button>
    </header>
    {error&&<div role="status" className="rounded-xl border border-amber-400/30 bg-amber-400/10 p-3 text-sm text-amber-200">
      Market history is temporarily unavailable.{data?" Showing the last loaded result.":" Please retry."}
    </div>}
    {!data&&loading&&<div className={panel} role="status">Loading completed market history…</div>}
    {data&&<>
      <div className={view==="EARTH"?"grid items-start gap-4 md:grid-cols-2":"space-y-4"}>
        {view!=="VENUS"&&<SignalPanel engine="MERCURY" data={data} compact={view==="EARTH"}/>}
        {view!=="MERCURY"&&<SignalPanel engine="VENUS" data={data} compact={view==="EARTH"}/>}
      </div>
      {view==="EARTH"&&<Link href="/paper-trading" className="inline-block text-sm text-cyan-300 underline">Open paper trading records</Link>}
    </>}
  </main>;
}

