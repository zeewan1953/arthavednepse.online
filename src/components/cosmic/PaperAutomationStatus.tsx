"use client";
import { useEffect, useState } from "react";
type View={validation:{passed:boolean;targetWinPct:number};status:{state:string;latestDate:string|null;message:string};
  ledger:{openPositions:unknown[];trades:number;winPct:number;portfolioReturnPct:number;pending:number;halted:boolean}|null};
export default function PaperAutomationStatus() {
  const [data,setData]=useState<View|null>(null),[error,setError]=useState(false);
  useEffect(()=>{
    let active=true;
    const load=()=>fetch("/api/axion/paper-automation",{cache:"no-store"}).then(r=>{if(!r.ok)throw new Error();return r.json();})
      .then(d=>{if(active){setData(d);setError(false);}}).catch(()=>{if(active)setError(true);});
    void load();const id=setInterval(load,60000);return ()=>{active=false;clearInterval(id);};
  },[]);
  return <section className="rounded-xl border border-white/15 bg-slate-900/70 p-4 text-sm text-slate-200 md:col-span-2 xl:col-span-3">
    <h2 className="font-semibold text-cyan-300">AXION Paper Research</h2>
    {error?<p>Status unavailable.</p>:!data?<p>Loading status…</p>:<>
      <p className="mt-1 text-amber-300">Experimental paper only · Validation {data.validation.passed?"passed":"not passed"}</p>
      <p>{data.status.message} {data.status.latestDate&&("Latest session: "+data.status.latestDate)}</p>
      <p>Target win rate {data.validation.targetWinPct}% · Paper positions {data.ledger?.openPositions?.length??0} · Closed {data.ledger?.trades??0}</p>
      {data.ledger&&<p>Paper return {data.ledger.portfolioReturnPct.toFixed(2)}% · Win rate {data.ledger.winPct.toFixed(2)}% · {data.ledger.halted?"Risk halt active":"Risk monitor active"}</p>}
    </>}
  </section>;
}
