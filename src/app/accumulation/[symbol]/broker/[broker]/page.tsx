"use client";
import { use, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";

type PeriodKey = "today" | "3d" | "7d" | "15d" | "1m";
const PERIODS: Array<{ key: PeriodKey; label: string }> = [
  { key: "today", label: "Today" },
  { key: "3d", label: "3 Days" },
  { key: "7d", label: "7 Days" },
  { key: "15d", label: "15 Days" },
  { key: "1m", label: "1 Month" },
];

type Resp = {
  s: string;
  symbol: string;
  brokerId: string;
  latestDate: string | null;
  isStale: boolean;
  hasData: boolean;
  totals: { buyQty: number; sellQty: number; buyAmt: number; sellAmt: number; netQty: number; netAmt: number };
  daily: Array<{ date: string; buyQty: number; sellQty: number; netQty: number; buyAmt: number; sellAmt: number; netAmt: number; active: boolean }>;
  bars: Array<{ date: string; close: number | null }>;
};

const fmt = (n: number | null | undefined, dp = 0) => n == null ? "—" : n.toLocaleString("en-IN", { maximumFractionDigits: dp, minimumFractionDigits: dp });
const sign = (n: number) => (n > 0 ? "+" : "") + fmt(n);

export default function BrokerDetailPage({ params }: { params: Promise<{ symbol: string; broker: string }> }) {
  const { symbol, broker } = use(params);
  const sym = decodeURIComponent(symbol).toUpperCase();
  const brokerId = decodeURIComponent(broker);
  const search = useSearchParams();
  const initial = (search.get("period") as PeriodKey) || "7d";
  const [period, setPeriod] = useState<PeriodKey>(PERIODS.some((p) => p.key === initial) ? initial : "7d");
  const [data, setData] = useState<Resp | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    fetch(`/api/accumulation/broker?symbol=${encodeURIComponent(sym)}&broker=${encodeURIComponent(brokerId)}&period=${period}`, { cache: "no-store" })
      .then((r) => r.json().then((j) => ({ ok: r.ok, j })))
      .then(({ ok, j }) => { if (!alive) return; if (!ok) setErr(j?.errmsg ?? "Failed to load"); else { setData(j as Resp); setErr(null); } })
      .catch((e) => { if (alive) setErr((e as Error).message); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [sym, brokerId, period]);

  const t = data?.totals;
  const spark = (data?.bars ?? []).filter((b) => b.close != null).slice(-30);

  return (
    <main className="mx-auto w-full max-w-[1000px] p-4">
      <Link href={`/accumulation/${encodeURIComponent(sym)}?period=${period}`} className="text-[11px] font-semibold text-muted hover:text-foreground">← {sym} intelligence</Link>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-bold text-foreground">Broker {brokerId} · {sym}</h1>
        <Link href={`/chart?symbol=${encodeURIComponent(sym)}`} className="rounded-md bg-[#172033] px-3 py-1.5 text-[11px] font-bold text-white">Open chart</Link>
        <div className="ml-auto flex gap-1" role="tablist" aria-label="Period">
          {PERIODS.map((p) => (
            <button key={p.key} role="tab" aria-selected={period === p.key} onClick={() => setPeriod(p.key)}
              className="rounded-md px-2 py-1 text-[10px] font-semibold"
              style={period === p.key ? { background: "#172033", color: "#fff" } : { background: "var(--surface-2)", color: "var(--muted)" }}>
              {p.label}
            </button>
          ))}
        </div>
      </div>
      <p className="mt-2 text-[10px] text-muted">
        A broker aggregates activity from many clients. It is not necessarily one investor, and broker flow is not proof of ownership change.
        {data?.latestDate ? ` Last verified session: ${data.latestDate}.` : ""}
        {data?.isStale ? " Data is stale; last verified result kept." : ""}
      </p>

      {loading && !data && <p className="mt-6 text-[12px] text-muted">Loading broker data…</p>}
      {err && <p className="mt-6 text-[12px] text-down">{err}</p>}
      {data && !data.hasData && <p className="mt-6 text-[12px] text-muted">PENDING DATA — no verified broker rows for {sym} in this window yet.</p>}

      {data?.hasData && t && (
        <>
          <section className="mt-4 grid grid-cols-2 gap-2 md:grid-cols-3">
            {[
              ["Gross buy quantity", fmt(t.buyQty)],
              ["Gross sell quantity", fmt(t.sellQty)],
              ["Net quantity", sign(t.netQty)],
              ["Gross buy amount", `Rs. ${fmt(t.buyAmt)}`],
              ["Gross sell amount", `Rs. ${fmt(t.sellAmt)}`],
              ["Net amount", `Rs. ${sign(t.netAmt)}`],
            ].map(([k, v]) => (
              <div key={k} className="rounded-xl border border-border bg-surface px-3 py-2">
                <div className="text-[9px] font-bold uppercase text-muted">{k}</div>
                <div className="text-[12px] font-bold text-foreground">{v}</div>
              </div>
            ))}
          </section>

          {spark.length >= 2 && (
            <div className="mt-3 rounded-xl border border-border bg-surface p-3">
              <h2 className="text-[12px] font-bold text-foreground">{sym} closing price (last {spark.length} sessions)</h2>
              <MiniChart bars={spark} />
            </div>
          )}

          <section className="mt-3 rounded-xl border border-border bg-surface p-3">
            <h2 className="text-[12px] font-bold text-foreground">Daily history — Broker {brokerId} in {sym}</h2>
            <table className="mt-2 w-full text-[11px]">
              <thead><tr className="text-left text-muted"><th className="py-1">Date</th><th>Buy qty</th><th>Sell qty</th><th>Net qty</th><th>Buy amt</th><th>Sell amt</th></tr></thead>
              <tbody>
                {data.daily.map((d) => (
                  <tr key={d.date} className="border-t border-border/40">
                    <td className="py-1">{d.date}</td>
                    <td>{d.active ? fmt(d.buyQty) : "—"}</td>
                    <td>{d.active ? fmt(d.sellQty) : "—"}</td>
                    <td style={{ color: d.netQty >= 0 ? "#00cc44" : "#e60000" }}>{d.active ? sign(d.netQty) : "—"}</td>
                    <td>{d.active ? fmt(d.buyAmt) : "—"}</td>
                    <td>{d.active ? fmt(d.sellAmt) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      )}
    </main>
  );
}

function MiniChart({ bars }: { bars: Array<{ date: string; close: number | null }> }) {
  const pts = bars.filter((b) => b.close != null) as Array<{ date: string; close: number }>;
  const min = Math.min(...pts.map((p) => p.close));
  const max = Math.max(...pts.map((p) => p.close));
  const span = max - min || 1;
  const w = 900, h = 120;
  const line = pts.map((p, i) => `${(i / (pts.length - 1)) * w},${h - 6 - ((p.close - min) / span) * (h - 12)}`).join(" ");
  const up = pts[pts.length - 1].close >= pts[0].close;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="mt-2 h-28 w-full" preserveAspectRatio="none" role="img" aria-label="Price chart">
      <polyline points={line} fill="none" stroke={up ? "#00cc44" : "#e60000"} strokeWidth={2} strokeLinejoin="round" />
    </svg>
  );
}
