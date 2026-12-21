"use client";
import { useEffect, useState } from "react";
import { describeGoodTrade } from "@/lib/suitability/engine";

type Row = { symbol: string; sector: string; ltp: number | null; changePct: number | null; detected: number; total: number; readiness: number; gate: string; noData: boolean };
const CACHE_KEY = "mercury_scan_all_v2";

export default function SuitabilityPanel() {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [cached, setCached] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    fetch("/api/mercury/scan-all")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!alive) return;
        if (d?.rows?.length) { setRows(d.rows); setCached(false); try { localStorage.setItem(CACHE_KEY, JSON.stringify(d.rows)); } catch {} }
        else { try { const raw = localStorage.getItem(CACHE_KEY); if (raw) { setRows(JSON.parse(raw)); setCached(true); } } catch {} }
      })
      .catch(() => {
        if (!alive) return;
        try { const raw = localStorage.getItem(CACHE_KEY); if (raw) { setRows(JSON.parse(raw)); setCached(true); } } catch {}
      })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, []);

  const top = [...rows]
    .filter((r) => !r.noData)
    .sort((a, b) => b.readiness - a.readiness || b.detected - a.detected)
    .slice(0, 8);

  return (
    <div className="rounded-xl border border-white/10 bg-white/5 p-3 text-xs space-y-3">
      <div className="flex items-center justify-between">
        <span className="font-semibold text-white/90">What Makes a Good NEPSE Trade</span>
        <span className="rounded bg-white/10 px-2 py-0.5 text-[10px] text-white/60">SHADOW_ONLY</span>
      </div>
      <ul className="list-disc space-y-0.5 pl-4 text-[11px] text-white/70">
        {describeGoodTrade().map((line) => <li key={line}>{line}</li>)}
      </ul>
      <div className="border-t border-white/10 pt-2">
        <div className="mb-1 text-[10px] text-white/60">Suitable right now (by signal readiness)</div>
        {cached && <div className="text-[10px] text-amber-400">Market closed/unavailable — showing cached last scan</div>}
        {loading && <div className="text-white/50">Loading…</div>}
        {!loading && !top.length && <div className="text-white/50">No data</div>}
        <div className="space-y-1">
          {top.map((r) => (
            <div key={r.symbol} className="flex items-center justify-between gap-2 text-[10px]">
              <span className="text-white/80">{r.symbol} <span className="text-white/40">{r.sector}</span></span>
              <span className="flex items-center gap-2">
                <span className={(r.changePct ?? 0) >= 0 ? "text-emerald-400" : "text-red-400"}>{r.changePct == null ? "—" : r.changePct.toFixed(2) + "%"}</span>
                <span className="text-white/70">{r.readiness}</span>
                <span className={r.gate === "READY_ALERT" ? "text-amber-400" : "text-white/40"}>{r.gate}</span>
              </span>
            </div>
          ))}
        </div>
      </div>
      <div className="text-[10px] text-white/40">Readiness = detected signals / total. It is not a validated win rate. Broker and fundamental overlays are missing.</div>
    </div>
  );
}
