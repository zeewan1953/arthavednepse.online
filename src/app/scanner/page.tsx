"use client";
import { useEffect, useState } from "react";

type Pick={symbol:string;sector:string;setup:string;score:{total:number};triggerPrice:number;stopPrice:number;
  target1:number;target2:number;entryLow:number;entryHigh:number;lastClose:number;signalDate:string};
type Watch={symbol:string;sector:string;decision:{trigger:number;close:number;score:number;date:string}};
type Scan={regime:{type:string};universeSize:number;excluded:unknown[];top20:Pick[];watchlist:Watch[];
  dataDate:string|null;scanMs:number;validation:{passed:boolean;targetWinPct:number;reason:string};
  diagnostics:{indexDate:string|null;matched:number}};
type Quote={symbol:string;price:number;ingestedAt:number};
type Phase={from:string;to:string;portfolioReturnPct:number;winPct:number;profitFactor:number|null;maxDrawdownPct:number;trades:number;haltedOn:string|null};
type Report={train:Phase;validation:Phase;holdout:Phase;assumptions:{limitations:string};selectionPassed:boolean};

const fmt=(n:number)=>Number.isFinite(n)?n.toFixed(2):"—";
export default function ScannerPage() {
  const [scan,setScan]=useState<Scan|null>(null);
  const [quotes,setQuotes]=useState<Record<string,Quote>>({});
  const [feedCheckedAt,setFeedCheckedAt]=useState(0);
  const [report,setReport]=useState<Report|null>(null);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    let active=true,working=false;
    const load=async()=>{
      if(working)return;working=true;
      try {const r=await fetch("/api/axion/scan",{cache:"no-store"});if(!r.ok)throw new Error("Scan unavailable");
        const d=await r.json();if(active){setScan(d);setError("");}}
      catch(e){if(active)setError(String(e));}finally{working=false;}
    };
    const quote=async()=>{try {const r=await fetch("/api/axion/quotes",{cache:"no-store"});if(!r.ok)return;
      const d=await r.json();if(active){setQuotes(Object.fromEntries((d.quotes as Quote[]).map(q=>[q.symbol,q])));setFeedCheckedAt(Number(d.checkedAt)||0);}}catch{}};
    const perf=async()=>{try{const r=await fetch("/api/axion/scanner-results");if(r.ok&&active)setReport(await r.json());}catch{}};
    void load();void quote();void perf();
    const a=setInterval(load,300000),b=setInterval(quote,10000);
    return ()=>{active=false;clearInterval(a);clearInterval(b);};
  },[]);
  const age=scan?.dataDate?(Date.now()-Date.parse(scan.dataDate+"T00:00:00Z"))/86400000:Infinity;
  const quoteStatus=(p:Pick)=>{
    const q=quotes[p.symbol];
    if(age>5)return "Daily data delayed";
    if(!q||!Number.isFinite(q.price)||q.price<=0||Date.now()-feedCheckedAt>90000||feedCheckedAt>Date.now()+60000)return "Quote delayed";
    return q.price>=p.entryLow&&q.price<=p.entryHigh?"In entry zone":"Outside entry zone";
  };
  return <main className="min-h-screen bg-slate-950 p-4 text-slate-100">
    <div className="mx-auto max-w-6xl space-y-5">
      <header><h1 className="text-2xl font-bold">ARTHAVED NEPSE Setup Scanner</h1>
        <p className="text-sm text-amber-300">Paper mode · Daily close confirmation</p></header>
      {error&&<p className="text-red-300">{error}</p>}
      {!scan?<p>Loading historical scan…</p>:<>
        <p className="text-sm text-slate-300">Regime {scan.regime.type} · Universe {scan.universeSize} · Excluded {scan.excluded.length}
          {" · "}Stock data {scan.dataDate??"unavailable"} · Index {scan.diagnostics?.indexDate??"unavailable"}</p>
        {(age>5||!scan.diagnostics?.matched)&&<p className="text-amber-300">Data is delayed or unavailable. Entry status is paused.</p>}
        <section className="rounded-xl border border-slate-800 p-4">
          <h2 className="font-semibold">Historical portfolio test</h2>
          {report?<>
            <p className="text-sm text-slate-300">{report.holdout.from} – {report.holdout.to}</p>
            <p className="text-sm text-slate-300">Return {fmt(report.holdout.portfolioReturnPct)}% · Win rate {fmt(report.holdout.winPct)}% ·
              {" "}PF {report.holdout.profitFactor==null?"—":fmt(report.holdout.profitFactor)} · Drawdown {fmt(report.holdout.maxDrawdownPct)}% · {report.holdout.trades} closed trades</p>
            {report.holdout.haltedOn&&<p className="text-xs text-amber-300">New entries halted on {report.holdout.haltedOn} by the drawdown rule.</p>}
            <details className="mt-2 text-sm text-slate-300"><summary className="cursor-pointer">All test periods and assumptions</summary>
              {[["Training",report.train],["Validation",report.validation],["Latest period",report.holdout]].map(([label,phase])=>{
                const p=phase as Phase;return <p key={String(label)} className="mt-1">{String(label)} · {p.from}–{p.to} · {p.trades} trades · {fmt(p.winPct)}% wins · {fmt(p.portfolioReturnPct)}% return</p>;
              })}
              <p className="mt-2 text-xs">{report.assumptions.limitations}</p>
            </details>
          </>:<p className="text-sm text-slate-400">Report unavailable.</p>}
          <p className="text-xs text-slate-400">Retrospective test. Scores are rankings, not win probabilities.</p>
        </section>
        {!scan.validation.passed&&<section className="rounded-xl border border-amber-700/60 p-4">
          <h2 className="font-semibold text-amber-300">Signals withheld</h2>
          <p className="text-sm text-slate-300">{scan.validation.reason} The target is {scan.validation.targetWinPct}% wins with positive returns.</p>
          <p className="text-xs text-slate-400">Unvalidated setups remain available for experimental paper research only.</p>
        </section>}
        {scan.validation.passed&&<>
        <section><h2 className="mb-2 text-lg font-semibold">Confirmed setups</h2>
          {scan.top20.length===0?<p className="text-slate-400">No confirmed setups meet the rules.</p>:
          <div className="overflow-x-auto rounded-xl border border-slate-800"><table className="w-full text-sm">
            <thead className="bg-slate-900 text-slate-300"><tr>{["Symbol","Setup","Score","Cached LTP","Entry zone","Stop","T1 / T2","Status"].map(x=><th key={x} className="p-2 text-left">{x}</th>)}</tr></thead>
            <tbody>{scan.top20.map(p=><tr key={p.symbol} className="border-t border-slate-800">
              <td className="p-2 font-semibold">{p.symbol}<div className="text-xs font-normal text-slate-400">{p.sector}</div></td>
              <td className="p-2">{p.setup}</td><td className="p-2">{p.score.total}</td>
              <td className="p-2">{quotes[p.symbol]?fmt(quotes[p.symbol].price):"—"}</td>
              <td className="p-2">{fmt(p.entryLow)}–{fmt(p.entryHigh)}</td><td className="p-2 text-red-300">{fmt(p.stopPrice)}</td>
              <td className="p-2 text-green-300">{fmt(p.target1)} / {fmt(p.target2)}
                <div className="text-xs">+{fmt((p.target1/p.entryHigh-1)*100)}% / +{fmt((p.target2/p.entryHigh-1)*100)}%</div></td>
              <td className="p-2">{quoteStatus(p)}<div className="text-xs text-slate-400">{p.signalDate}</div></td>
            </tr>)}</tbody>
          </table></div>}
        </section>
        <section><h2 className="text-lg font-semibold">Breakout watch</h2>
          <p className="text-xs text-slate-400">Near resistance. Confirmation is still pending.</p>
          {scan.watchlist.length?scan.watchlist.map(w=><div key={w.symbol} className="border-b border-slate-800 py-2 text-sm">
            <b>{w.symbol}</b> · Close {fmt(w.decision.close)} · Pivot {fmt(w.decision.trigger)} · Score {w.decision.score}
          </div>):<p className="text-slate-400">No near-pivot setups.</p>}
        </section>
        </>}
        <p className="text-xs text-slate-400">Quotes refresh every 10 seconds from the local cache. The feed is checked during market hours. Daily setups refresh every five minutes. Entry zones are conditional and may be missed.</p>
      </>}
    </div>
  </main>;
}
