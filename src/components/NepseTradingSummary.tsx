"use client";
import { useMemo } from "react";
import Link from "next/link";
import { usePersistentPoll } from "@/lib/useLive";

type SectorRow = {
  symbol: string;
  ltp: number;
  open: number;
  high: number;
  low: number;
  volume: number;
  point_change: number;
  percentage_change: number;
  previous_close: number;
};

type LatestDate = { date_stockdata: string; date_indices: string };

const fmt = (n: number | null | undefined, dp = 2) =>
  n === null || n === undefined || Number.isNaN(n)
    ? "—"
    : n.toLocaleString("en-IN", { minimumFractionDigits: dp, maximumFractionDigits: dp });

const fmtVol = (n: number | null | undefined) => {
  if (!n || Number.isNaN(n)) return "—";
  if (n >= 1e7) return `${(n / 1e7).toFixed(2)} Cr`;
  if (n >= 1e5) return `${(n / 1e5).toFixed(2)} L`;
  return Math.round(n).toLocaleString("en-IN");
};

export default function NepseTradingSummary() {
  // Calm persisted polling (cached across navigation, paused when tab hidden)
  // replaces aggressive 5s polling that caused UI lag.
  const sectors = usePersistentPoll<SectorRow[]>(
    "/api/nepsetrading?path=" + encodeURIComponent("/market-summary/sectors-heatmap"),
    60_000,
  );
  const marquee = usePersistentPoll<SectorRow[]>(
    "/api/nepsetrading?path=" + encodeURIComponent("/market-summary/second-marquee"),
    60_000,
  );
  const latest = usePersistentPoll<LatestDate>(
    "/api/nepsetrading?path=" + encodeURIComponent("/market-summary/latest-date"),
    120_000,
  );

  const sectorRows = useMemo(
    () => (Array.isArray(sectors.data) ? sectors.data : []),
    [sectors.data],
  );
  const marqueeRows = useMemo(
    () => (Array.isArray(marquee.data) ? marquee.data.filter((r) => r.symbol !== "NEPSE") : []),
    [marquee.data],
  );

  const sortedSectors = useMemo(
    () => [...sectorRows].sort((a, b) => (b.percentage_change ?? 0) - (a.percentage_change ?? 0)),
    [sectorRows],
  );

  const maxAbsPct = useMemo(
    () => Math.max(1, ...sortedSectors.map((r) => Math.abs(r.percentage_change ?? 0))),
    [sortedSectors],
  );

  return (
    <section className="ref-card overflow-hidden p-3 sm:p-5">
      {/* Organized header */}
      <div className="ref-card-header flex-wrap border-b border-[#DCE6F5] pb-3">
        <div>
          <h2 className="ref-card-title">
            <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="#0866E8" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" />
            </svg>
            Sector Performance &amp; Sub-Indices
          </h2>
          <p className="mt-0.5 text-[12px] text-[#526581]">
            Sorted by % change · Hover any row for quick scanning
          </p>
        </div>
        <div className="flex items-center gap-3">
          {latest.data?.date_stockdata ? (
            <span className="rounded-full border border-[#DCE6F5] bg-[#F4F8FF] px-2.5 py-1 text-[11px] font-semibold text-[#526581]">
              As of {latest.data.date_stockdata}
            </span>
          ) : sectors.loading ? (
            <span className="text-[11px] font-medium text-[#7C8BA3]">Loading…</span>
          ) : null}
          <Link href="/sectors" className="text-[12.5px] font-semibold text-[#0866E8] hover:underline">
            Sector Heatmap →
          </Link>
        </div>
      </div>

      {/* Sub-indices strip */}
      {marqueeRows.length > 0 && (
        <div className="ref-tabs-scroll mb-4 flex gap-2.5 pb-1">
          {marqueeRows.slice(0, 12).map((r) => {
            const up = (r.percentage_change ?? 0) >= 0;
            return (
              <div
                key={r.symbol}
                className="shrink-0 rounded-[8px] border border-[#DCE6F5] bg-[#F4F8FF] px-2.5 py-1.5 sm:px-3 sm:py-2"
                style={{ minWidth: "112px" }}
              >
                <div className="truncate text-[11px] font-bold text-[#10264B]">{r.symbol}</div>
                <div className="mt-0.5 flex items-baseline justify-between gap-2 tabular-nums">
                  <span className="text-[13px] font-extrabold text-[#10264B]">{fmt(r.ltp)}</span>
                  <span
                    className="rounded px-1.5 py-0.5 text-[10.5px] font-bold"
                    style={
                      up
                        ? { background: "var(--positive-soft)", color: "var(--positive)" }
                        : { background: "var(--negative-soft)", color: "var(--negative)" }
                    }
                  >
                    {up ? "+" : ""}{fmt(r.percentage_change)}%
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Clean Sector Performance Table */}
      {sortedSectors.length > 0 ? (
        <div className="overflow-x-auto rounded-[8px] border border-[#DCE6F5]">
          <table className="ref-table w-full text-left">
            <thead>
              <tr>
                <th className="px-3.5 py-2.5">Sector / Index</th>
                <th className="px-3 py-2.5 text-right">LTP</th>
                <th className="hidden px-3 py-2.5 text-right md:table-cell">Open</th>
                <th className="hidden px-3 py-2.5 text-right sm:table-cell">High</th>
                <th className="hidden px-3 py-2.5 text-right sm:table-cell">Low</th>
                <th className="px-3 py-2.5 text-right">Change</th>
                <th className="px-3.5 py-2.5 text-right">% Change</th>
                <th className="hidden w-[120px] px-3 py-2.5 md:table-cell">Momentum</th>
                <th className="hidden px-3.5 py-2.5 text-right lg:table-cell">Volume</th>
              </tr>
            </thead>
            <tbody>
              {sortedSectors.map((r) => {
                const pt = r.point_change ?? 0;
                const pc = r.percentage_change ?? 0;
                const up = pc >= 0;
                const widthPct = Math.min(100, Math.round((Math.abs(pc) / maxAbsPct) * 100));
                return (
                  <tr key={r.symbol}>
                    <td className="px-3.5 py-2.5 font-bold text-[#10264B]">{r.symbol}</td>
                    <td className="px-3 py-2.5 text-right font-semibold text-[#10264B]">{fmt(r.ltp)}</td>
                    <td className="hidden px-3 py-2.5 text-right text-[#526581] md:table-cell">{fmt(r.open)}</td>
                    <td className="hidden px-3 py-2.5 text-right text-[#526581] sm:table-cell">{fmt(r.high)}</td>
                    <td className="hidden px-3 py-2.5 text-right text-[#526581] sm:table-cell">{fmt(r.low)}</td>
                    <td
                      className="px-3 py-2.5 text-right font-semibold"
                      style={{ color: pt === 0 ? "#526581" : pt > 0 ? "var(--positive)" : "var(--negative)" }}
                    >
                      {pt > 0 ? "+" : ""}{fmt(pt)}
                    </td>
                    <td className="px-3.5 py-2.5 text-right">
                      <span
                        className="inline-block rounded-full px-2 py-0.5 text-[11.5px] font-bold"
                        style={
                          pc === 0
                            ? { background: "#F4F8FF", color: "#526581" }
                            : up
                              ? { background: "var(--positive-soft)", color: "var(--positive)" }
                              : { background: "var(--negative-soft)", color: "var(--negative)" }
                        }
                      >
                        {pc > 0 ? "+" : ""}{fmt(pc)}%
                      </span>
                    </td>
                    <td className="hidden px-3 py-2.5 md:table-cell">
                      <div className="h-2 w-full overflow-hidden rounded-full bg-[#EAF2FF]">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${widthPct}%`,
                            background: up ? "var(--positive)" : "var(--negative)",
                          }}
                        />
                      </div>
                    </td>
                    <td className="hidden px-3.5 py-2.5 text-right text-[#526581] lg:table-cell">
                      {fmtVol(r.volume)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : sectors.loading ? (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 animate-pulse">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-11 rounded-[8px] bg-[#F4F8FF]" />
          ))}
        </div>
      ) : (
        <div className="rounded-[8px] border border-dashed border-[#DCE6F5] bg-[#F4F8FF] px-4 py-6 text-center text-xs text-[#7C8BA3]">
          Sector data is temporarily unavailable.
        </div>
      )}

      {sectors.error && (
        <p className="mt-2.5 text-[11.5px] font-medium text-[#E53945]">{sectors.error}</p>
      )}
    </section>
  );
}
