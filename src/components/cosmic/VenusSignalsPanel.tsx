"use client";
import { useEffect, useState } from "react";

type F = { name: string; status: string; detail?: string };
type Resp = { symbol: string; features: F[]; candleCount: number };

export default function VenusSignalsPanel({ symbol = "ADBL" }: { symbol?: string }) {
  const [data, setData] = useState<Resp | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let alive = true;
    setLoading(true);
    fetch(`/api/venus/analyze?symbol=${encodeURIComponent(symbol)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (alive) setData(d); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [symbol]);
  const detected = data?.features?.filter((f) => f.status === "DETECTED").length ?? 0;
  const total = data?.features?.length ?? 0;
  return (
    <div className="rounded-xl border border-white/10 bg-white/5 p-3 text-xs">
      <div className="mb-2 flex items-center justify-between">
        <span className="font-semibold text-white/90">Venus SMC — {symbol}</span>
        <span className="rounded bg-white/10 px-2 py-0.5 text-[10px] text-white/80">{detected}/{total} DETECTED</span>
      </div>
      {loading && <div className="text-white/50">Loading…</div>}
      {!loading && (!data || !data.features?.length) && <div className="text-white/50">No data</div>}
      <ul className="space-y-1">
        {data?.features?.map((f, i) => (
          <li key={i} className="flex items-center justify-between gap-2">
            <span className="truncate text-white/70">{f.name}</span>
            <span className={f.status === "DETECTED" ? "text-emerald-400" : "text-white/40"}>{f.status}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
