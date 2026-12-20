"use client";
import { useEffect, useState, useMemo } from "react";

type Ev = { type: string; status: string; detail?: string };
type Row = {
  symbol: string; sector: string;
  ltp: number | null; changePct: number | null;
  detected: number; total: number; activeSignals: string[];
  readiness: number; gate: string; noData: boolean; status: string;
  events?: Ev[];
};

const FILTERS = ["all", "signals", "ready_alerts", "sector", "mean_score"] as const;
type Filter = typeof FILTERS[number];
const CACHE_KEY = "mercury_scan_all_v2";

export default function MarketScanBoard() {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [cached, setCached] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [sector, setSector] = useState<string>("ALL");
  const [drill, setDrill] = useState<Row | null>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    fetch("/api/mercury/scan-all")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!alive) return;
        if (d?.rows?.length) {
          setRows(d.rows); setCached(false);
          try { localStorage.setItem(CACHE_KEY, JSON.stringify(d.rows)); } catch {}
        } else {
          try { const raw = localStorage.getItem(CACHE_KEY); if (raw) { setRows(JSON.parse(raw)); setCached(true); } } catch {}
        }
      })
      .catch(() => {
        if (!alive) return;
        try { const raw = localStorage.getItem(CACHE_KEY); if (raw) { setRows(JSON.parse(raw)); setCached(true); } } catch {}
      })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, []);

  const sectors = useMemo(() => ["ALL", ...Array.from(new Set(rows.map((r) => r.sector))).sort()], [rows]);

  const filtered = useMemo(() => {
    let r = [...rows];
    if (filter === "signals") r = r.filter((x) => x.detected > 0);
    if (filter === "ready_alerts") r = r.filter((x) => x.readiness >= 75 && !x.noData);
    if (sector !== "ALL") r = r.filter((x) => x.sector === sector);
    if (filter === "mean_score") r.sort((a, b) => b.readiness - a.readiness);
    else r.sort((a, b) => (b.readiness - a.readiness) || ((b.changePct ?? 0) - (a.changePct ?? 0)));
    return r;
  }, [rows, filter, sector]);

  const meanScore = filtered.length ? Math.round(filtered.reduce((s, r) => s + r.readiness, 0) / filtered.length) : 0;

  return (
    <div className="rounded-xl border border-white/10 bg-white/5 p-3 text-xs space-y-2">
      <div className="flex items-center justify-between">
        <span className="font-semibold text-white/90">Market Scan Board</span>
        <span className="text-[10px] text-white/50">{rows.length} symbols · mean score {meanScore}</span>
      </div>
      {cached && <div className="text-[10px] text-amber-400">Market closed/unavailable — showing cached last scan</div>}
      <div className="flex flex-wrap items-center gap-1">
        {FILTERS.map((f) => (
          <button key={f} onClick={() => setFilter(f)}
            className={`rounded px-2 py-0.5 text-[10px] ${filter === f ? "bg-white/20 text-white" : "bg-white/5 text-white/60"}`}>
            {f}
          </button>
        ))}
        <select value={sector} onChange={(e) => setSector(e.target.value)}
          className="rounded bg-white/10 px-2 py-0.5 text-[10px] text-white/80">
          {sectors.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      </div>
      {loading && <div className="text-white/50">Loading…</div>}
      {!loading && (
        <div className="max-h-72 overflow-auto">
          <table className="w-full text-[10px]">
            <thead className="sticky top-0 bg-neutral-900 text-white/60">
              <tr>
                <th className="text-left">Symbol</th>
                <th className="text-right">LTP</th>
                <th className="text-right">%Chg</th>
                <th className="text-center">Sig</th>
                <th className="text-right">Ready</th>
                <th className="text-center">Gate</th>
                <th className="text-right">WR</th>
                <th className="text-right">PF</th>
                <th className="text-center">N/30</th>
              </tr>
            </thead>
            <tbody>
              {filtered.slice(0, 200).map((r) => (
                <tr key={r.symbol} className="cursor-pointer hover:bg-white/5" onClick={() => setDrill(r)}>
                  <td className="text-white/80">{r.symbol}<span className="text-white/40"> {r.sector !== "UNKNOWN" ? "" : ""}</span></td>
                  <td className="text-right text-white/80">{r.ltp ?? "—"}</td>
                  <td className={`text-right ${(r.changePct ?? 0) >= 0 ? "text-emerald-400" : "text-red-400"}`}>
                    {r.changePct == null ? "—" : r.changePct.toFixed(2) + "%"}
                  </td>
                  <td className="text-center text-white/80">{r.detected}/{r.total}</td>
                  <td className="text-right text-white/80">{r.readiness}</td>
                  <td className={`text-center ${r.gate === "READY_ALERT" ? "text-amber-400" : "text-white/50"}`}>{r.gate}</td>
                  <td className="text-right text-white/40">n/a</td>
                  <td className="text-right text-white/40">n/a</td>
                  <td className="text-center text-white/40">—/30</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {drill && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={() => setDrill(null)}>
          <div className="w-full max-w-lg rounded-xl border border-white/20 bg-neutral-900 p-4 text-xs" onClick={(e) => e.stopPropagation()}>
            <div className="mb-2 flex items-center justify-between">
              <span className="font-semibold text-white">{drill.symbol} — {drill.sector}</span>
              <button className="text-white/60" onClick={() => setDrill(null)}>close</button>
            </div>
            <div className="mb-2 text-white/70">
              LTP {drill.ltp ?? "—"} · Chg {drill.changePct ?? "—"}% · Readiness {drill.readiness} · Gate {drill.gate}
            </div>
            <div className="mb-2 flex flex-wrap gap-1">
              {drill.activeSignals.length ? drill.activeSignals.map((s) => (
                <span key={s} className="rounded bg-emerald-500/20 px-2 py-0.5 text-[10px] text-emerald-300">{s}</span>
              )) : <span className="text-white/50">No active signals</span>}
            </div>
            <div className="max-h-60 overflow-auto space-y-1">
              {(drill.events ?? []).map((e, i) => (
                <div key={i} className="flex justify-between gap-2 text-[10px]">
                  <span className="text-white/70">{e.type}</span>
                  <span className={e.status === "DETECTED" ? "text-emerald-400" : "text-white/40"}>{e.status}{e.detail ? ` · ${e.detail}` : ""}</span>
                </div>
              ))}
            </div>
            <div className="mt-2 text-[10px] text-white/40">Per-symbol WR/PF not shown: no validated per-symbol backtest. Shadow-only.</div>
          </div>
        </div>
      )}
    </div>
  );
}
