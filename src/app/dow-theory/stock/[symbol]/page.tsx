"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";

const TF = ["1D", "1W", "1M", "3M", "1Y"] as const;
type Tf = (typeof TF)[number];
const C = { green: "#0F9D6B", red: "#E05263", blue: "#278BCB", purple: "#8565CC", orange: "#E6A13A", grey: "#8292A6" };
const colorFor = (s: string) => s === "Bullish" ? C.green : s === "Bearish" ? C.red : s === "Sideways" ? C.orange : s === "Transition" ? C.purple : C.grey;
const sign = (v: number | null) => v == null ? "N/A" : `${v > 0 ? "+" : ""}${Math.round(v)}`;

export default function DowTheoryStockPage() {
  const params = useParams<{ symbol: string }>();
  const sp = useSearchParams();
  const symbol = decodeURIComponent(params.symbol);
  const [tf, setTf] = useState<Tf>((sp.get("tf") as Tf) || "1D");
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    fetch(`/api/dow-theory/stock/${encodeURIComponent(symbol)}?tf=${tf}`)
      .then((r) => r.json())
      .then((j) => { if (j.error) throw new Error(j.error); setData(j); })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [symbol, tf]);

  const a = data?.analysis;
  const signed = a?.signedStrength ?? (a?.strength == null ? null : a.structure === "Bearish" ? -a.strength : a.structure === "Bullish" ? a.strength : 0);
  const close = a?.breakout?.close;
  const bull = a?.breakout?.bullishLevel;
  const bear = a?.breakout?.bearishLevel;
  const state = a?.breakout?.state;
  return (
    <div className="mx-auto max-w-4xl space-y-3 p-2.5">
      <div className="rounded-xl border p-3" style={{ borderColor: "#E7ECF2", background: "linear-gradient(135deg,#FFFFFF,#EFF7FF)" }}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Link href="/dow-theory" className="text-sm font-bold" style={{ color: C.blue }}>← Back</Link>
            <h1 className="text-lg font-black text-[#1D2939]">{data?.name ?? symbol} ({symbol})</h1>
            {a && <span className="rounded-full px-2 py-0.5 text-[10px] font-bold" style={{ background: colorFor(a.structure) + "20", color: colorFor(a.structure) }}>{a.structure}</span>}
          </div>
          <div className="flex items-center gap-1.5">
            {TF.map((t) => <button key={t} onClick={() => setTf(t)} className="rounded-lg px-2.5 py-1 text-[11px] font-bold"
              style={tf === t ? { background: C.blue, color: "#fff" } : { background: "#E7F1FF", color: C.blue }}>{t}</button>)}
            <Link href={`/chart?symbol=${encodeURIComponent(symbol)}`} className="ml-1 flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-bold"
              style={{ borderColor: "#DCE9F7", background: "#E7F1FF", color: C.blue }}>
              <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><path d="M4 19V9m5 10V5m5 14v-7m5 7V7" /></svg>
              Chart
            </Link>
          </div>
        </div>
        {loading && <div className="mt-2 text-sm text-[#667085]">Loading…</div>}
        {error && <div className="mt-2 text-sm text-red-600">{error}</div>}
        {a && (
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            <div className="rounded-lg border bg-white p-2" style={{ borderColor: "#E7ECF2" }}>
              <div className="text-[9px] uppercase text-[#667085]">Signed Trend Strength</div>
              <div className="text-2xl font-black tabular-nums" style={{ color: colorFor(a.structure) }}>{sign(signed)}<span className="text-[10px] font-semibold text-[#667085]"> /100</span></div>
              <div className="mt-1 h-2 rounded-full" style={{ background: "#E7ECF2" }}><div className="h-full rounded-full" style={{ width: `${Math.abs(signed ?? 0)}%`, background: colorFor(a.structure) }} /></div>
              <div className="mt-1 text-[9px] text-[#667085]">{a.strengthComplete ? "Complete score" : "Incomplete score"} · {a.candleCount} candles · {a.dataStatus}</div>
            </div>
            <div className="rounded-lg border bg-white p-2" style={{ borderColor: "#E7ECF2" }}>
              <div className="text-[9px] uppercase text-[#667085]">Confirmation</div>
              <div className="mt-1 text-[11px] font-bold" style={{ color: C.green }}>Bullish confirmation above {bull?.toFixed(2) ?? "—"}</div>
              <div className="text-[11px] font-bold" style={{ color: C.red }}>Bearish confirmation below {bear?.toFixed(2) ?? "—"}</div>
              <div className="mt-1 text-[11px] font-bold" style={{ color: state === "bullish-confirmed" || state === "bullish-potential" ? C.green : state === "bearish-confirmed" || state === "bearish-potential" ? C.red : C.blue }}>
                Current: {close?.toFixed(2) ?? "—"} · {state === "bullish-confirmed" ? "Bullish structure change confirmed" : state === "bearish-confirmed" ? "Bearish structure change confirmed" : state === "bullish-potential" ? "Potential bullish break — structure not yet HH+HL" : state === "bearish-potential" ? "Potential bearish break — structure not yet LH+LL" : "Inside range — no break"}
              </div>
              <div className="text-[9px] text-[#667085]">
                {a.breakout?.distanceBullishPct != null ? `${a.breakout.distanceBullishPct.toFixed(2)}% below bull level` : ""} {a.breakout?.distanceBearishPct != null ? ` · ${a.breakout.distanceBearishPct.toFixed(2)}% above bear level` : ""}
              </div>
            </div>
          </div>
        )}
      </div>

      {a && (
        <div className="rounded-xl border bg-white p-3" style={{ borderColor: "#E7ECF2" }}>
          <div className="grid gap-2 sm:grid-cols-2">
            <div>
              <div className="text-[11px] font-bold text-[#1D2939]">Structure</div>
              <div className="mt-1 flex flex-wrap gap-1 text-[10px] font-bold">
                <span className="rounded px-2 py-0.5" style={{ background: a.hh ? C.green + "18" : "#F1F3F6", color: a.hh ? C.green : C.grey }}>HH {a.hh ? "✓" : "✗"}</span>
                <span className="rounded px-2 py-0.5" style={{ background: a.hl ? C.green + "18" : "#F1F3F6", color: a.hl ? C.green : C.grey }}>HL {a.hl ? "✓" : "✗"}</span>
                <span className="rounded px-2 py-0.5" style={{ background: a.lh ? C.red + "18" : "#F1F3F6", color: a.lh ? C.red : C.grey }}>LH {a.lh ? "✓" : "✗"}</span>
                <span className="rounded px-2 py-0.5" style={{ background: a.ll ? C.red + "18" : "#F1F3F6", color: a.ll ? C.red : C.grey }}>LL {a.ll ? "✓" : "✗"}</span>
              </div>
              <div className="mt-2 text-[10px] text-[#667085]">Highs {a.swings.highs.length} · Lows {a.swings.lows.length} · Volume ratio {a.volumeRatio?.toFixed(2) ?? "N/A"}</div>
              <div className="mt-1 text-[10px] text-[#667085]">Components: Structure {a.components.structure ?? "N/A"} · Breakout {a.components.breakout ?? "N/A"} · MTF {a.components.multiTimeframe?.toFixed(0) ?? "N/A"} · Volume {a.components.volume ?? "N/A"} · Persistence {a.components.persistence?.toFixed(1) ?? "N/A"}</div>
            </div>
            <div>
              <div className="text-[11px] font-bold text-[#1D2939]">Multi-timeframe (signed)</div>
              <div className="mt-1 grid grid-cols-5 gap-1">
                {(["1D", "1W", "1M", "3M", "1Y"] as Tf[]).map((t) => {
                  const x = data.timeframes[t];
                  const sq = x.signedStrength ?? (x.strength == null ? null : x.structure === "Bearish" ? -x.strength : x.structure === "Bullish" ? x.strength : 0);
                  return <div key={t} className="rounded border bg-[#F8FBFF] p-1 text-center" style={{ borderColor: "#E7ECF2" }}>
                    <div className="text-[9px] font-bold text-[#667085]">{t}</div>
                    <div className="text-[10px] font-black" style={{ color: colorFor(x.structure) }}>{sign(sq)}</div>
                    <div className="text-[8px]" style={{ color: colorFor(x.structure) }}>{x.structure}</div>
                  </div>;
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}