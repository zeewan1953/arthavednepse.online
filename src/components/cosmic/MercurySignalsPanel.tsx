"use client";
import { useEffect, useState } from "react";

type Ev = { type: string; status: string; price: number; volume: number; timeframe: string; detail?: string };
type Resp = { symbol: string; events: Ev[]; candleCount: number };

export default function MercurySignalsPanel({ symbol }: { symbol: string }) {
  const cacheKey = `mercury_scan_${symbol}`;
  const [data, setData] = useState<Resp | null>(null);
  const [loading, setLoading] = useState(true);
  const [cached, setCached] = useState(false);
  useEffect(() => {
    let alive = true;
    setLoading(true);
    fetch(`/api/mercury/scan?symbol=${encodeURIComponent(symbol)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!alive) return;
        if (d) { setData(d); setCached(false); try { localStorage.setItem(cacheKey, JSON.stringify(d)); } catch {} }
        else {
          // market closed / unavailable: fall back to cached data
          try {
            const raw = localStorage.getItem(cacheKey);
            if (raw) { setData(JSON.parse(raw)); setCached(true); }
          } catch {}
        }
      })
      .catch(() => {
        if (!alive) return;
        try {
          const raw = localStorage.getItem(cacheKey);
          if (raw) { setData(JSON.parse(raw)); setCached(true); }
        } catch {}
      })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [symbol]);
  const detected = data?.events?.filter((e) => e.status === "DETECTED").length ?? 0;
  const total = data?.events?.length ?? 0;
  return (
    <div className="rounded-xl border border-white/10 bg-white/5 p-3 text-xs">
      <div className="mb-2 flex items-center justify-between">
        <span className="font-semibold text-white/90">Mercury Signals — {symbol}</span>
        <span className="rounded bg-white/10 px-2 py-0.5 text-[10px] text-white/80">{detected}/{total} DETECTED</span>
      </div>
      {loading && <div className="text-white/50">Loading…</div>}
      {cached && <div className="text-[10px] text-amber-400">Market closed/unavailable — showing cached last scan</div>}
      {!loading && (!data || !data.events?.length) && <div className="text-white/50">No data</div>}
      <ul className="space-y-1">
        {data?.events?.map((e, i) => (
          <li key={i} className="flex items-center justify-between gap-2">
            <span className="truncate text-white/70">{e.type}</span>
            <span className={e.status === "DETECTED" ? "text-emerald-400" : "text-white/40"}>{e.status}</span>
          </li>
        ))}
      </ul>
      {data && <div className="mt-2 text-[10px] text-white/40">candles: {data.candleCount}</div>}
    </div>
  );
}
