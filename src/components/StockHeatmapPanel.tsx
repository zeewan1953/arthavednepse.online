"use client";
import { useEffect, useState, useMemo } from "react";

type StockData = { symbol: string; pctChange: number; turnover: number; close: number };
type HeatmapResp = { date: string | null; stocks: StockData[] };

function stockColor(pct: number): string {
  if (pct === null || pct === undefined || Number.isNaN(pct)) return "#6B7280";
  if (pct === 0) return "#6B7280";
  const a = Math.abs(pct);
  if (pct > 0) {
    if (a >= 5) return "#004D00";
    if (a >= 3) return "#006A00";
    if (a >= 1) return "#087443";
    return "#16A477";
  }
  if (a >= 5) return "#7A0000";
  if (a >= 3) return "#9B1C2A";
  if (a >= 1) return "#B42332";
  return "#E45B65";
}

export default function StockHeatmapPanel() {
  const [data, setData] = useState<HeatmapResp | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const load = () => {
    setLoading(true);
    setErr(null);
    fetch("/api/stocks/heatmap?limit=72", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) setData(d as HeatmapResp);
        else setErr("Could not load stock heatmap.");
      })
      .catch(() => setErr("Could not load stock heatmap."))
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, []);

  const stocks = data?.stocks ?? [];
  const date = data?.date ?? null;

  return (
    <section className="ref-card p-2">
      <div className="ref-card-header flex-wrap gap-2">
        <h2 className="ref-card-title text-[14.5px]">
          Stock Heatmap
        </h2>
        {date && <span className="text-[11px] font-mono text-[#7C8BA3]">{date}</span>}
      </div>

      {loading && stocks.length === 0 && (
        <div className="py-6 text-center text-[12px] text-[#7C8BA3]">Loading stock heatmap…</div>
      )}
      {err && <div className="py-4 text-center text-[12px] text-[#E53945]">{err}</div>}
      {!loading && stocks.length === 0 && !err && (
        <div className="py-6 text-center text-[12px] text-[#7C8BA3]">No stock data available.</div>
      )}

      {stocks.length > 0 && (
        <>
          <div className="grid grid-cols-6 gap-0.5 sm:grid-cols-8 md:grid-cols-10 lg:grid-cols-12 sm:gap-0.5">
            {stocks.map((s) => (
              <div
                key={s.symbol}
                className="flex flex-col items-center justify-center rounded-[2px] px-0.5 py-0.5 text-center text-white sm:px-0.5 sm:py-0.5 sm:rounded-[3px]"
                style={{ background: stockColor(s.pctChange) }}
                title={`${s.symbol} ${s.pctChange > 0 ? "+" : ""}${s.pctChange}%`}
              >
                <div className="truncate text-[6.5px] font-bold leading-tight sm:text-[7.5px]">{s.symbol}</div>
                <div className="text-[6px] font-semibold opacity-95 sm:text-[7px]">
                  {s.pctChange > 0 ? "+" : ""}{s.pctChange.toFixed(1)}%
                </div>
              </div>
            ))}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-3 text-[10px] text-[#7C8BA3]">
            <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm" style={{ background: "#004D00" }} /> Strong up</span>
            <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm" style={{ background: "#087443" }} /> Up</span>
            <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm" style={{ background: "#6B7280" }} /> Flat</span>
            <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm" style={{ background: "#B42332" }} /> Down</span>
            <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm" style={{ background: "#7A0000" }} /> Strong down</span>
          </div>
        </>
      )}
    </section>
  );
}