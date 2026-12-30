"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";

const TF = ["1D", "1W", "1M", "3M", "1Y"] as const;
type Tf = (typeof TF)[number];
const C = { green: "#0F9D6B", red: "#E05263", blue: "#278BCB", purple: "#8565CC", orange: "#E6A13A", grey: "#8292A6" };
const colorFor = (s: string) => s === "Bullish" ? C.green : s === "Bearish" ? C.red : s === "Sideways" ? C.orange : s === "Transition" ? C.purple : C.grey;
const sign = (v: number | null) => v == null ? "N/A" : `${v > 0 ? "+" : ""}${Math.round(v)}`;

export default function DowTheoryIndexPage() {
  const params = useParams<{ index: string }>();
  const sp = useSearchParams();
  const indexName = decodeURIComponent(params.index);
  const [tf, setTf] = useState<Tf>((sp.get("tf") as Tf) || "1D");
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState("All");
  const [q, setQ] = useState("");

  useEffect(() => {
    setLoading(true);
    fetch(`/api/dow-theory/index/${encodeURIComponent(indexName)}?tf=${tf}`)
      .then((r) => r.json())
      .then((j) => { if (j.error) throw new Error(j.error); setData(j); })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [indexName, tf]);

  const stocks = useMemo(() => {
    if (!data?.stocks) return [];
    return data.stocks.filter((s: any) => {
      if (filter !== "All" && s.selected.structure !== filter) return false;
      if (q.trim()) {
        const qq = q.toLowerCase();
        if (!s.symbol.toLowerCase().includes(qq) && !s.name.toLowerCase().includes(qq)) return false;
      }
      return true;
    });
  }, [data, filter, q]);

  const a = data?.indexAnalysis;
  const signed = a?.signedStrength ?? (a?.strength == null ? null : a.structure === "Bearish" ? -a.strength : a.structure === "Bullish" ? a.strength : 0);
  const counts = useMemo(() => {
    const all = data?.stocks ?? [];
    return {
      Bullish: all.filter((s: any) => s.selected.structure === "Bullish").length,
      Bearish: all.filter((s: any) => s.selected.structure === "Bearish").length,
      Sideways: all.filter((s: any) => s.selected.structure === "Sideways").length,
      Transition: all.filter((s: any) => s.selected.structure === "Transition").length,
      "Insufficient Data": all.filter((s: any) => s.selected.structure === "Insufficient Data").length,
    };
  }, [data]);

  return (
    <div className="mx-auto max-w-6xl space-y-3 p-2.5">
      <div className="rounded-xl border p-3" style={{ borderColor: "#E7ECF2", background: "linear-gradient(135deg,#FFFFFF,#EFF7FF)" }}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Link href={`/dow-theory?tf=${tf}`} className="text-sm font-bold" style={{ color: C.blue }}>← Back</Link>
            <h1 className="text-lg font-black text-[#1D2939]">{indexName}</h1>
            {a && <span className="rounded-full px-2 py-0.5 text-[10px] font-bold" style={{ background: colorFor(a.structure) + "20", color: colorFor(a.structure) }}>{a.structure}</span>}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {TF.map((t) => <button key={t} onClick={() => setTf(t)} className="rounded-lg px-2.5 py-1 text-[11px] font-bold"
              style={tf === t ? { background: C.blue, color: "#fff" } : { background: "#E7F1FF", color: C.blue }}>{t}</button>)}
          </div>
        </div>
        {a && <div className="mt-2 grid gap-2 sm:grid-cols-3">
          <div className="rounded-lg border bg-white p-2" style={{ borderColor: "#E7ECF2" }}>
            <div className="text-[9px] uppercase text-[#667085]">Signed Trend Strength</div>
            <div className="text-2xl font-black tabular-nums" style={{ color: colorFor(a.structure) }}>{sign(signed)}<span className="text-[10px] font-semibold text-[#667085]"> /100</span></div>
            <div className="mt-1 h-2 rounded-full" style={{ background: "#E7ECF2" }}><div className="h-full rounded-full" style={{ width: `${Math.abs(signed ?? 0)}%`, background: colorFor(a.structure) }} /></div>
          </div>
          <div className="rounded-lg border bg-white p-2" style={{ borderColor: "#E7ECF2" }}>
            <div className="text-[9px] uppercase text-[#667085]">Confirmation Levels</div>
            <div className="mt-1 text-[11px] font-bold" style={{ color: C.green }}>Bullish above {a.breakout?.bullishLevel?.toFixed(2) ?? "—"}</div>
            <div className="text-[11px] font-bold" style={{ color: C.red }}>Bearish below {a.breakout?.bearishLevel?.toFixed(2) ?? "—"}</div>
            <div className="text-[9px] text-[#667085]">Current close {a.breakout?.close?.toFixed(2) ?? "—"}</div>
          </div>
          <div className="rounded-lg border bg-white p-2" style={{ borderColor: "#E7ECF2" }}>
            <div className="text-[9px] uppercase text-[#667085]">Constituents</div>
            <div className="text-[11px] font-bold text-[#1D2939]">{data?.constituents?.total} total · {data?.constituents?.analysed} analysed · {data?.constituents?.unavailable} unavailable</div>
            <div className="mt-1 flex flex-wrap gap-1 text-[9px] font-bold">
              {Object.entries(counts).map(([k, v]) => <span key={k} className="rounded px-1.5 py-0.5" style={{ background: colorFor(k) + "18", color: colorFor(k) }}>{k} {v}</span>)}
            </div>
          </div>
        </div>}
      </div>

      <div className="rounded-xl border bg-white p-3" style={{ borderColor: "#E7ECF2" }}>
        <div className="flex flex-wrap items-center gap-2">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search symbol/name" className="rounded-lg border px-2 py-1.5 text-xs" style={{ borderColor: "#E7ECF2" }} />
          <select value={filter} onChange={(e) => setFilter(e.target.value)} className="rounded-lg border px-2 py-1.5 text-xs" style={{ borderColor: "#E7ECF2" }}>
            {["All", "Bullish", "Bearish", "Sideways", "Transition", "Insufficient Data"].map((f) => <option key={f}>{f}</option>)}
          </select>
          <span className="text-xs text-[#667085]">Showing {stocks.length} / {data?.stocks?.length ?? 0}</span>
        </div>
        {loading && <div className="mt-2 text-sm text-[#667085]">Loading…</div>}
        {error && <div className="mt-2 text-sm text-red-600">{error}</div>}

        <div className="mt-2 space-y-1.5">
          {stocks.map((s: any) => {
            const x = s.selected;
            const color = colorFor(x.structure);
            const sg = x.signedStrength ?? (x.strength == null ? null : x.structure === "Bearish" ? -x.strength : x.structure === "Bullish" ? x.strength : 0);
            return (
              <div key={s.symbol} className="rounded-lg border p-2" style={{ borderColor: "#E7ECF2", background: "#F8FBFF" }}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <Link href={`/dow-theory/stock/${encodeURIComponent(s.symbol)}?tf=${tf}`} className="text-[13px] font-black" style={{ color: C.blue }}>{s.symbol}</Link>
                      <span className="rounded-full px-2 py-0.5 text-[9px] font-bold" style={{ background: color + "20", color }}>{x.structure}</span>
                    </div>
                    <div className="truncate text-[10px] text-[#667085]">{s.name}</div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <div className="text-right">
                      <div className="text-sm font-black tabular-nums" style={{ color }}>{sign(sg)}</div>
                      <div className="text-[9px] text-[#667085]">signed</div>
                    </div>
                    <Link href={`/chart?symbol=${encodeURIComponent(s.symbol)}`} title={`Open ${s.symbol} chart`}
                      className="grid h-8 w-8 place-items-center rounded-lg border" style={{ borderColor: "#DCE9F7", background: "#E7F1FF", color: C.blue }}>
                      <svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><path d="M4 19V9m5 10V5m5 14v-7m5 7V7" /></svg>
                    </Link>
                  </div>
                </div>
                <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full" style={{ background: "#E7ECF2" }}>
                  <div className="h-full rounded-full" style={{ width: `${Math.abs(sg ?? 0)}%`, background: color }} />
                </div>
                <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[9px] font-semibold">
                  <span style={{ color: "#667085" }}>Current {x.breakout?.close?.toFixed(2) ?? "—"}</span>
                  <span style={{ color: C.green }}>Bullish confirmation above {x.breakout?.bullishLevel?.toFixed(2) ?? "—"}</span>
                  <span style={{ color: C.red }}>Bearish confirmation below {x.breakout?.bearishLevel?.toFixed(2) ?? "—"}</span>
                  <span style={{ color: "#667085" }}>{x.hh ? "HH" : x.lh ? "LH" : "—"} + {x.hl ? "HL" : x.ll ? "LL" : "—"}</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}