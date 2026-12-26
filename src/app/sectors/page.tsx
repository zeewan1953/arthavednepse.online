"use client";
import { useMemo, useState } from "react";
import { usePoll } from "@/lib/useLive";

type SectorData = {
  sector: string;
  stockCount: number;
  totalTurnover: number;
  avgPctChange: number | null;
  topGainer: { symbol: string; pctChange: number } | null;
  topLoser: { symbol: string; pctChange: number } | null;
};

type HeatmapResp = {
  date: string | null;
  sectors: SectorData[];
};

type StockRow = {
  symbol: string;
  name: string;
  sector: string | null;
  close: number;
  changePct: number;
};

type StockHeatmapResp = { rows: StockRow[]; cached?: boolean };

function sectorColor(pct: number | null): string {
  if (pct === null || pct === undefined || Number.isNaN(pct)) return "#6B7280";
  if (pct === 0) return "#6B7280";
  if (pct > 0) {
    if (pct >= 7) return "#005400";
    if (pct >= 3) return "#005F00";
    if (pct >= 1) return "#006A00";
    return "#007500";
  }
  const a = Math.abs(pct);
  if (a >= 7) return "#5F0000";
  if (a >= 3) return "#6A0000";
  if (a >= 1) return "#750000";
  return "#800000";
}

function stockColor(pct: number): string {
  if (pct === 0) return "#6B7280";
  if (pct > 0) {
    if (pct >= 7) return "#005400";
    if (pct >= 3) return "#005F00";
    if (pct >= 1) return "#006A00";
    return "#007500";
  }
  const a = Math.abs(pct);
  if (a >= 7) return "#5F0000";
  if (a >= 3) return "#6A0000";
  if (a >= 1) return "#750000";
  return "#800000";
}

export default function SectorsPage() {
  const heatmap = usePoll<HeatmapResp>("/api/sectors/heatmap", 30_000);
  const stockHeatmap = usePoll<StockHeatmapResp>("/api/stock-heatmap", 60_000);

  const [selectedSector, setSelectedSector] = useState<string | null>(null);

  const sectors = heatmap.data?.sectors ?? [];
  const date = heatmap.data?.date ?? null;
  const stockRows = stockHeatmap.data?.rows ?? [];

  const filteredStocks = useMemo(() => {
    if (!selectedSector) return stockRows;
    return stockRows.filter((r) => r.sector === selectedSector);
  }, [stockRows, selectedSector]);

  const loading = heatmap.loading && sectors.length === 0;

  return (
    <div className="w-full space-y-4 px-2 sm:px-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold font-space"># Sector Heatmap</h1>
        {date && (
          <span className="text-xs text-muted font-mono">{date}</span>
        )}
      </div>

      {loading ? (
        <div className="card p-8 text-center text-muted">Loading…</div>
      ) : sectors.length === 0 ? (
        <div className="card p-8 text-center text-muted">
          <p>No sector data available for today</p>
        </div>
      ) : (
        <>
          {/* Sector Heatmap */}
          <div className="grid grid-cols-2 gap-1 sm:grid-cols-4">
            <button
              type="button"
              onClick={() => setSelectedSector(null)}
              className={`min-h-[42px] rounded-[6px] px-2 py-1.5 text-left text-white transition-opacity hover:opacity-90 ${
                selectedSector === null ? "ring-2 ring-white/60" : ""
              }`}
              style={{ background: "#374151" }}
            >
              <div className="truncate text-[11.5px] font-bold leading-tight">
                All Sectors
              </div>
              <div className="text-[10.5px] opacity-80">
                {stockRows.length} stocks
              </div>
            </button>
            {sectors.map((s) => {
              const sel = selectedSector === s.sector;
              return (
                <button
                  key={s.sector}
                  type="button"
                  onClick={() =>
                    setSelectedSector(sel ? null : s.sector)
                  }
                  className={`min-h-[42px] rounded-[6px] px-2 py-1.5 text-left text-white transition-opacity hover:opacity-90 ${
                    sel ? "ring-2 ring-white/60" : ""
                  }`}
                  style={{ background: sectorColor(s.avgPctChange) }}
                >
                  <div className="truncate text-[11.5px] font-bold leading-tight">
                    {s.sector}
                  </div>
                  <div className="text-[10.5px] opacity-90">
                    {s.avgPctChange !== null && s.avgPctChange !== undefined
                      ? `${s.avgPctChange > 0 ? "+" : ""}${s.avgPctChange}%`
                      : "—"}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Stock Heatmap */}
          <div className="mt-2">
            <div className="mb-1 text-[12px] font-semibold text-muted">
              Stock Heatmap
              {selectedSector ? ` · ${selectedSector}` : " · All Sectors"}
            </div>
            <div className="flex flex-wrap gap-1 max-h-[70vh] overflow-y-auto pr-1 w-full">
              {filteredStocks.map((r) => (
                <div
                  key={r.symbol}
                  className="flex h-[40px] w-[40px] shrink-0 flex-col items-center justify-center rounded-[4px] text-white"
                  style={{ background: stockColor(r.changePct) }}
                  title={`${r.symbol} ${r.changePct > 0 ? "+" : ""}${r.changePct}%`}
                >
                  <div className="text-[9px] font-bold leading-none">{r.symbol}</div>
                  <div className="mt-0.5 text-[8px] leading-none">
                    {r.changePct > 0 ? "+" : ""}
                    {r.changePct}%
                  </div>
                </div>
              ))}
            </div>
            {filteredStocks.length === 0 && (
              <div className="card p-4 text-center text-xs text-muted">
                No stocks available for this sector.
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
