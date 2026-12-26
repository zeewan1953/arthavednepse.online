"use client";
import { useEffect, useState } from "react";

type Sector = { symbol: string; name: string; rsRatio: number; rsMomentum: number; quadrant: string; asOf: string; trail: { rr: number; rm: number; d: string }[] };

const QCOLOR: Record<string,string> = { Leading: "text-emerald-400", Weakening: "text-amber-400", Lagging: "text-red-400", Improving: "text-blue-400" };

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

  if (loading) return <div className="min-h-screen bg-[#0b0f17] text-gray-100 p-6 text-center text-gray-400">Loading…</div>;
  if (err) return <div className="min-h-screen bg-[#0b0f17] text-gray-100 p-6 text-center text-red-400">{err}</div>;
  if (!data) return null;

  return (
    <div className="min-h-screen bg-[#0b0f17] text-gray-100 p-4 space-y-4">
      <div>
        <h1 className="text-[18px] font-bold">Sector Rotation (RRG)</h1>
        <p className="text-[11px] text-gray-400">Benchmark: {data.benchmark} · as of {data.asOf} · {data.sectors.length} sectors</p>
      </div>

      <div className="grid grid-cols-4 gap-2">
        {["Leading","Weakening","Lagging","Improving"].map((q) => (
          <div key={q} className="rounded-lg border border-gray-800 bg-gray-900/60 p-3 text-center">
            <div className={`text-[11px] font-bold ${QCOLOR[q]}`}>{q}</div>
            <div className="text-[20px] font-bold">{data.counts[q]}</div>
          </div>
        ))}
      </div>

      <div className="rounded-lg border border-gray-800 bg-gray-900/60 p-3">
        <div className="text-[11px] font-bold mb-2">Sector Table</div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead><tr className="border-b border-gray-800 text-gray-400">
              <th className="px-2 py-1 text-left">Sector</th>
              <th className="px-2 py-1 text-right">RS-Ratio</th>
              <th className="px-2 py-1 text-right">RS-Momentum</th>
              <th className="px-2 py-1 text-left">Quadrant</th>
            </tr></thead>
            <tbody>
              {data.sectors.map((s: Sector) => (
                <tr key={s.symbol} className="border-b border-gray-800/50">
                  <td className="px-2 py-1">{s.name}</td>
                  <td className="px-2 py-1 text-right">{s.rsRatio}</td>
                  <td className="px-2 py-1 text-right">{s.rsMomentum}</td>
                  <td className={`px-2 py-1 font-bold ${QCOLOR[s.quadrant]}`}>{s.quadrant}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="text-[10px] text-gray-500">{data.method}</div>
    </div>
  );
}