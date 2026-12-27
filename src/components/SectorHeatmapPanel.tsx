"use client";
import { useEffect, useState, useMemo } from "react";

type SectorData = {
  sector: string;
  stockCount: number;
  totalTurnover: number;
  avgPctChange: number | null;
  topGainer: { symbol: string; pctChange: number } | null;
  topLoser: { symbol: string; pctChange: number } | null;
};

type HeatmapResp = { date: string | null; sectors: SectorData[] };

function sectorColor(pct: number | null): string {
  if (pct === null || pct === undefined || Number.isNaN(pct)) return "#6B7280";
  if (pct === 0) return "#6B7280";
  if (pct > 0) {
    if (pct >= 5) return "#005400";
    if (pct >= 3) return "#006A00";
    if (pct >= 1) return "#007A3D";
    return "#16A477";
  }
  const a = Math.abs(pct);
  if (a >= 5) return "#5F0000";
  if (a >= 3) return "#7A0000";
  if (a >= 1) return "#9B1C2A";
  return "#E45B65";
}

export default function SectorHeatmapPanel() {
  const [data, setData] = useState<HeatmapResp | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  const load = () => {
    setLoading(true);
    setErr(null);
    fetch("/api/sectors/heatmap", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) setData(d as HeatmapResp);
        else setErr("Could not load sector heatmap.");
      })
      .catch(() => setErr("Could not load sector heatmap."))
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, []);

  const sectors = data?.sectors ?? [];
  const date = data?.date ?? null;

  const maxTurnover = useMemo(() => Math.max(...sectors.map((s) => s.totalTurnover || 0), 1), [sectors]);

  return (
    <section className="ref-card p-3">
      <div className="ref-card-header flex-wrap gap-2">
        <h2 className="ref-card-title text-[14.5px]">
          <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="#0866E8" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="3" y="3" width="7" height="7" rx="1" />
            <rect x="14" y="3" width="7" height="7" rx="1" />
            <rect x="3" y="14" width="7" height="7" rx="1" />
            <rect x="14" y="14" width="7" height="7" rx="1" />
          </svg>
          Sector Heatmap
        </h2>
        {date && <span className="text-[11px] font-mono text-[#7C8BA3]">{date}</span>}
        <button
          onClick={load}
          className="ml-auto rounded-[6px] border border-[#DCE6F5] bg-[#F4F8FF] px-2.5 py-1 text-[11px] font-semibold text-[#526581] hover:bg-[#EAF2FF]"
        >
          Refresh
        </button>
      </div>

      {loading && sectors.length === 0 && (
        <div className="py-6 text-center text-[12px] text-[#7C8BA3]">Loading sector heatmap…</div>
      )}
      {err && <div className="py-4 text-center text-[12px] text-[#E53945]">{err}</div>}
      {!loading && sectors.length === 0 && !err && (
        <div className="py-6 text-center text-[12px] text-[#7C8BA3]">No sector data available.</div>
      )}

      {sectors.length > 0 && (
        <>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-4">
            {sectors.map((s) => {
              const sel = selected === s.sector;
              const pct = s.avgPctChange;
              const intensity = Math.min(100, ((s.totalTurnover || 0) / maxTurnover) * 100);
              return (
                <button
                  key={s.sector}
                  type="button"
                  onClick={() => setSelected(sel ? null : s.sector)}
                  className="group relative overflow-hidden rounded-[8px] px-2.5 py-2 text-left text-white transition-all duration-200 hover:scale-[1.02] hover:shadow-md"
                  style={{ background: sectorColor(pct) }}
                >
                  <div
                    className="pointer-events-none absolute inset-0 opacity-20"
                    style={{
                      background: `linear-gradient(135deg, rgba(255,255,255,0.25) 0%, transparent 60%)`,
                      width: `${intensity}%`,
                    }}
                  />
                  <div className="relative">
                    <div className="truncate text-[12px] font-bold leading-tight">{s.sector}</div>
                    <div className="mt-0.5 text-[11px] font-semibold opacity-95">
                      {pct !== null && pct !== undefined
                        ? `${pct > 0 ? "+" : ""}${pct.toFixed(2)}%`
                        : "—"}
                    </div>
                    <div className="mt-0.5 text-[9.5px] opacity-75">
                      {s.stockCount} stocks · {((s.totalTurnover || 0) / 1e7).toFixed(1)}Cr
                    </div>
                    {sel && s.topGainer && (
                      <div className="mt-1 text-[9px] opacity-90">
                        ↑ {s.topGainer.symbol} {s.topGainer.pctChange > 0 ? "+" : ""}{s.topGainer.pctChange}%
                        {s.topLoser ? ` · ↓ ${s.topLoser.symbol}` : ""}
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-3 text-[10px] text-[#7C8BA3]">
            <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm" style={{ background: "#005400" }} /> Strong up</span>
            <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm" style={{ background: "#16A477" }} /> Up</span>
            <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm" style={{ background: "#6B7280" }} /> Flat</span>
            <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm" style={{ background: "#E45B65" }} /> Down</span>
            <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm" style={{ background: "#5F0000" }} /> Strong down</span>
            <span className="ml-auto">Tap a sector for top gainer/loser.</span>
          </div>
        </>
      )}
    </section>
  );
}
