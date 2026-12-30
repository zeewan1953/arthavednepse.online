"use client";
import { useEffect, useState } from "react";

type Sector = { symbol: string; name: string; rsRatio: number; rsMomentum: number; quadrant: string };
type Flow = { sector: string; buyQty: number; sellQty: number; netQty: number; buyAmt: number; sellAmt: number };
type StockFlow = { symbol: string; name: string; sector: string; buyQty: number; sellQty: number; netQty: number };

function fmt(n: number) { return n.toLocaleString("en-IN"); }

const QCOLOR: Record<string, string> = { Leading: "text-emerald-600", Weakening: "text-amber-600", Lagging: "text-red-600", Improving: "text-blue-600" };

export default function SectorRotationPage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true); setErr(null);
    fetch("/api/sector-rotation")
      .then((r) => r.json())
      .then((j) => { if (!alive) return; if (j.s === "error") throw new Error(j.error); setData(j); })
      .catch((e) => { if (alive) setErr((e as Error)?.message ?? "Failed"); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, []);

  if (loading) return <div className="min-h-screen bg-[#F5F7FB] p-6 text-center text-[#667085]">Loading…</div>;
  if (err) return <div className="min-h-screen bg-[#F5F7FB] p-6 text-center text-red-600">{err}</div>;
  if (!data) return null;

  const sectorFlow: Flow[] = data.sectorFlow || [];
  const topInflow: StockFlow[] = data.topInflow || [];
  const topOutflow: StockFlow[] = data.topOutflow || [];
  const maxSecNet = Math.max(...sectorFlow.map((s) => Math.abs(s.netQty)), 1);
  const maxStockNet = Math.max(...[...topInflow, ...topOutflow].map((s) => Math.abs(s.netQty)), 1);

  // flow arrows: from top outflow sectors to top inflow sectors
  const outSectors = sectorFlow.filter((s) => s.netQty < 0).slice(0, 3);
  const inSectors = sectorFlow.filter((s) => s.netQty > 0).slice(0, 3);

  return (
    <div className="min-h-screen bg-[#F5F7FB] text-[#1D2939] p-4 space-y-4 max-w-[1200px] mx-auto">
      <div>
        <h1 className="text-[20px] font-bold text-[#1D2939]">Sector Rotation</h1>
        <p className="text-[11px] text-[#667085]">Benchmark: {data.benchmark} · as of {data.asOf} · {data.sectors.length} sectors · money flow over last 5 trading days</p>
      </div>

      {/* Quadrant counts */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {["Leading","Weakening","Lagging","Improving"].map((q) => (
          <div key={q} className="rounded-lg border border-[#E7ECF2] bg-white p-3 text-center shadow-sm">
            <div className={`text-[11px] font-bold ${QCOLOR[q]}`}>{q}</div>
            <div className="text-[20px] font-bold text-[#1D2939]">{data.counts[q]}</div>
          </div>
        ))}
      </div>

      {/* Sector money flow bars */}
      <div className="rounded-lg border border-[#E7ECF2] bg-white p-4 shadow-sm">
        <div className="text-[13px] font-bold mb-3 text-[#1D2939]">Sector Rotation (Avg % Change)</div>
        <div className="space-y-2">
          {sectorFlow.map((s) => {
            const w = (Math.abs(s.netQty) / maxSecNet) * 100;
            const isIn = s.netQty >= 0;
            return (
              <div key={s.sector}>
                <div className="flex items-center justify-between text-[11px] mb-0.5">
                  <span className="font-semibold text-[#1D2939]">{s.sector}</span>
                  <span className={`tabular-nums font-bold ${isIn ? "text-emerald-600" : "text-red-600"}`}>
                    {isIn ? "▲" : "▼"} {s.netQty}%
                  </span>
                </div>
                <div className="h-3 w-full rounded-full bg-[#F2F4F7] overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{ width: `${w}%`, backgroundColor: isIn ? "#16A36A" : "#D66B7D", marginLeft: isIn ? "0" : "auto" }}
                  />
                </div>
                <div className="text-[9px] text-[#667085] mt-0.5">{s.buyQty} stocks averaged</div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Flow arrows between sectors */}
      <div className="rounded-lg border border-[#E7ECF2] bg-white p-4 shadow-sm">
        <div className="text-[13px] font-bold mb-3 text-[#1D2939]">Money Flow Direction</div>
        <div className="flex flex-wrap items-center justify-center gap-3">
          {outSectors.map((o, i) => (
            <div key={o.sector} className="flex items-center gap-2">
              <span className="rounded bg-red-50 px-2 py-1 text-[11px] font-bold text-red-600">{o.sector}</span>
              <span className="text-red-400 text-[16px]">➔</span>
              <span className="rounded bg-emerald-50 px-2 py-1 text-[11px] font-bold text-emerald-600">{inSectors[i % inSectors.length]?.sector}</span>
            </div>
          ))}
          {outSectors.length === 0 && <div className="text-[11px] text-[#667085]">No outflow detected</div>}
        </div>
        <p className="mt-2 text-[10px] text-[#667085] text-center">Arrows indicate rotation from weakening sectors to leading sectors.</p>
      </div>

      {/* Top inflow & outflow stocks */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-lg border border-[#E7ECF2] bg-white p-4 shadow-sm">
          <div className="text-[13px] font-bold mb-3 text-emerald-600">Top Inflow Stocks (Money Entering)</div>
          <div className="space-y-2">
            {topInflow.map((s) => (
              <div key={s.symbol}>
                <div className="flex items-center justify-between text-[11px] mb-0.5">
                  <span className="font-semibold text-[#1D2939]">{s.symbol} <span className="text-[9px] text-[#667085]">{s.sector}</span></span>
                  <span className="tabular-nums font-bold text-emerald-600">+{s.netQty}%</span>
                </div>
                <div className="h-2.5 w-full rounded-full bg-[#F2F4F7] overflow-hidden">
                  <div className="h-full rounded-full bg-[#16A36A]" style={{ width: `${(Math.abs(s.netQty) / maxStockNet) * 100}%` }} />
                </div>
              </div>
            ))}
            {topInflow.length === 0 && <div className="text-[11px] text-[#667085]">No inflow data</div>}
          </div>
        </div>
        <div className="rounded-lg border border-[#E7ECF2] bg-white p-4 shadow-sm">
          <div className="text-[13px] font-bold mb-3 text-red-600">Top Outflow Stocks (Money Leaving)</div>
          <div className="space-y-2">
            {topOutflow.map((s) => (
              <div key={s.symbol}>
                <div className="flex items-center justify-between text-[11px] mb-0.5">
                  <span className="font-semibold text-[#1D2939]">{s.symbol} <span className="text-[9px] text-[#667085]">{s.sector}</span></span>
                  <span className="tabular-nums font-bold text-red-600">{s.netQty}%</span>
                </div>
                <div className="h-2.5 w-full rounded-full bg-[#F2F4F7] overflow-hidden">
                  <div className="h-full rounded-full bg-[#D66B7D]" style={{ width: `${(Math.abs(s.netQty) / maxStockNet) * 100}%` }} />
                </div>
              </div>
            ))}
            {topOutflow.length === 0 && <div className="text-[11px] text-[#667085]">No outflow data</div>}
          </div>
        </div>
      </div>

      {/* RRG sector table (compact) */}
      <div className="rounded-lg border border-[#E7ECF2] bg-white p-3 shadow-sm">
        <div className="text-[11px] font-bold mb-2 text-[#1D2939]">Sector RRG Table</div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead><tr className="border-b border-[#E7ECF2] text-[#667085]">
              <th className="px-2 py-1 text-left">Sector</th>
              <th className="px-2 py-1 text-right">RS-Ratio</th>
              <th className="px-2 py-1 text-right">RS-Momentum</th>
              <th className="px-2 py-1 text-left">Quadrant</th>
            </tr></thead>
            <tbody>
              {data.sectors.map((s: Sector) => (
                <tr key={s.symbol} className="border-b border-[#E7ECF2]/50">
                  <td className="px-2 py-1 text-[#1D2939]">{s.name}</td>
                  <td className="px-2 py-1 text-right">{s.rsRatio}</td>
                  <td className="px-2 py-1 text-right">{s.rsMomentum}</td>
                  <td className={`px-2 py-1 font-bold ${QCOLOR[s.quadrant]}`}>{s.quadrant}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="text-[10px] text-[#667085]">{data.method}</div>
    </div>
  );
}
