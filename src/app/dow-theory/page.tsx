"use client";
import { useEffect, useState } from "react";
import Link from "next/link";

type Resp = {
  indices: any[];
  summary: { totalIndices: number; uniqueStocks: number; analysedStocks: number; unavailableStocks: number };
};
const TF = ["1D", "1W", "1M", "3M", "1Y"] as const;
const C = { green: "#0F9D6B", deepGreen: "#087A37", red: "#E05263", blue: "#278BCB", purple: "#8565CC", orange: "#E6A13A", grey: "#8292A6" };
const colorFor = (s: string) => s === "Bullish" ? C.green : s === "Bearish" ? C.red : s === "Sideways" ? C.orange : s === "Transition" ? C.purple : C.grey;
const sign = (v: number | null) => v == null ? "N/A" : `${v > 0 ? "+" : ""}${Math.round(v)}`;

function StrengthBar({ signed, color }: { signed: number | null; color: string }) {
  const mag = Math.max(0, Math.min(100, Math.abs(signed ?? 0)));
  return <div className="mt-1 h-2.5 w-full overflow-hidden rounded-full" style={{ background: "#E7ECF2" }}>
    <div className="h-full rounded-full transition-all" style={{ width: `${mag}%`, background: color }} />
  </div>;
}

function BreadthBar({ up, down, flat }: { up: number; down: number; flat: number }) {
  const total = up + down + flat || 1;
  return <div className="mt-1 flex h-1.5 w-full overflow-hidden rounded-full" style={{ background: "#E7ECF2" }}>
    <div style={{ width: `${(up / total) * 100}%`, background: C.green }} />
    <div style={{ width: `${(flat / total) * 100}%`, background: C.grey }} />
    <div style={{ width: `${(down / total) * 100}%`, background: C.red }} />
  </div>;
}

export default function DowTheoryPage() {
  const [tf, setTf] = useState<(typeof TF)[number]>("1D");
  const [data, setData] = useState<Resp | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    fetch(`/api/dow-theory/indices?tf=${tf}`)
      .then((r) => r.json())
      .then((j) => { if (j.error) throw new Error(j.error); setData(j); })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [tf]);

  return (
    <div className="mx-auto max-w-6xl space-y-3 p-2.5">
      <div className="rounded-xl border p-3" style={{ borderColor: "#E7ECF2", background: "linear-gradient(135deg,#FFFFFF,#EFF7FF)" }}>
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h1 className="text-lg font-black text-[#1D2939]">Dow Theory – Trend Analysis</h1>
            <p className="text-[11px] text-[#667085]">Index structure + real constituent breadth. Green = bullish, red = bearish. Signed strength shows direction.</p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {TF.map((t) => <button key={t} onClick={() => setTf(t)} className="rounded-lg px-3 py-1.5 text-xs font-bold"
              style={tf === t ? { background: C.blue, color: "#fff" } : { background: "#E7F1FF", color: C.blue }}>{t}</button>)}
          </div>
        </div>
        {data?.summary && (
          <div className="mt-2 grid grid-cols-2 gap-2 text-[11px] sm:grid-cols-4">
            {[
              ["Indices", data.summary.totalIndices, C.blue],
              ["Unique Stocks", data.summary.uniqueStocks, C.purple],
              ["Analysed", data.summary.analysedStocks, C.green],
              ["Unavailable", data.summary.unavailableStocks, C.grey],
            ].map(([label, value, color]: any) => <div key={label} className="rounded-lg border bg-white p-2" style={{ borderColor: "#E7ECF2" }}>
              <div className="text-[9px] uppercase" style={{ color: "#667085" }}>{label}</div>
              <div className="text-base font-black" style={{ color }}>{value}</div>
            </div>)}
          </div>
        )}
      </div>

      {loading && <div className="text-sm text-[#667085]">Loading…</div>}
      {error && <div className="text-sm text-red-600">{error}</div>}

      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {data?.indices.map((idx) => {
          const a = idx.analysis;
          const color = colorFor(a.structure);
          const signed = a.signedStrength ?? (a.strength == null ? null : a.structure === "Bearish" ? -a.strength : a.structure === "Bullish" ? a.strength : 0);
          const b = a.breadth;
          return (
            <Link key={idx.name} href={`/dow-theory/${encodeURIComponent(idx.name)}?tf=${tf}`}
              className="block rounded-xl border bg-white p-3 transition hover:shadow-md" style={{ borderColor: "#E7ECF2", borderTop: `3px solid ${color}` }}>
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-[13px] font-black text-[#1D2939]">{idx.name}</div>
                  <div className="text-[9px] text-[#667085]">{a.basis === "constituent-breadth" ? "Constituent breadth" : "Index structure"} · {idx.lastUpdated ?? "—"}</div>
                </div>
                <span className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold" style={{ background: color + "20", color }}>{a.structure}</span>
              </div>

              <div className="mt-2 flex items-end justify-between">
                <div>
                  <div className="text-[9px] uppercase text-[#667085]">Trend Strength</div>
                  <div className="text-xl font-black tabular-nums" style={{ color }}>{sign(signed)}<span className="text-[10px] font-semibold text-[#667085]"> / 100</span></div>
                </div>
                <div className="text-right text-[9px] text-[#667085]">
                  <div>{idx.constituentCount} stocks</div>
                  <div>{idx.analysedCount} analysed · {idx.unavailableCount} unavailable</div>
                </div>
              </div>
              <StrengthBar signed={signed} color={color} />
              {b ? <>
                <BreadthBar up={b.up} down={b.down} flat={b.flat} />
                <div className="mt-1 flex justify-between text-[9px] font-semibold">
                  <span style={{ color: C.green }}>▲ {b.up} up</span>
                  <span style={{ color: C.red }}>▼ {b.down} down</span>
                  <span style={{ color: C.grey }}>• {b.flat} flat</span>
                </div>
              </> : <div className="mt-1 text-[9px] text-[#667085]">Structure: {a.hh ? "HH" : a.lh ? "LH" : "—"} + {a.hl ? "HL" : a.ll ? "LL" : "—"} · {a.candleCount} candles</div>}
            </Link>
          );
        })}
      </div>
    </div>
  );
}