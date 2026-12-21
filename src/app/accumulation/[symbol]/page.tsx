"use client";
import { use, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import BrokerFlowLab from "@/components/accumulation/BrokerFlowLab";
import { readCache, writeCache } from "@/lib/clientCache";
import type { BrokerLab } from "@/lib/accumulation/brokerLab";

type PeriodKey = "today" | "3d" | "7d" | "15d" | "1m";
const PERIODS: Array<{ key: PeriodKey; label: string }> = [
  { key: "today", label: "Today" },
  { key: "3d", label: "3 Days" },
  { key: "7d", label: "7 Days" },
  { key: "15d", label: "15 Days" },
  { key: "1m", label: "1 Month" },
];

type Broker = { brokerId: string; buyQty: number; sellQty: number; netQty: number; buyAmt: number; sellAmt: number; netAmt: number };
type Detail = {
  s: string;
  symbol: string;
  period: PeriodKey;
  latestDate: string | null;
  isStale: boolean;
  hasData: boolean;
  overview: {
    classification: string; score: number; scoreBand: string; confidence: number; status: string;
    phase: string; phaseStart: string | null; phaseDurationSessions: number; confirmations: number;
    weakeningSessions: number; conflictingSessions: number; netQty: number; netAmt: number;
    priceConfirm: string; volumeConfirm: string; sectorConfirm: string; marketChangePct: number | null;
    backtestStatus: string;
    participation?: { buySidePct: number | null; sellSidePct: number | null; balance: number | null; lean: string; note: string } | null;
    concentration?: { top2BuySharePct: number | null; top2SellSharePct: number | null; topNetBuySharePct: number | null; topNetSellSharePct: number | null } | null;
  } | null;
  brokerFlow: {
    buyers: Broker[]; sellers: Broker[];
    daily: Array<{ date: string; grossBuyQty: number; grossSellQty: number; netQty: number; netBuyers: number; netSellers: number }>;
    totals: { grossBuyQty: number; grossSellQty: number; netQty: number; grossBuyAmt: number; grossSellAmt: number; netAmt: number } | null;
  };
  sector: { sector: string | null; subSector: string | null; sectorChangePct: number | null; relativeStrengthPct: number | null; status: string; participation: number | null; coverageNote: string };
  technical: { rsi: number | null; macd: { macd: number; signal: number | null; histogram: number | null } | null; sma20: number | null; sma50: number | null; ema20: number | null; lastClose: number | null; support: number | null; resistance: number | null; volumeAvailable: boolean; status: string };
  history: Array<{ date: string; grossBuyQty: number; grossSellQty: number; netQty: number; netAmt: number; decision: string; score: number | null }>;
  persisted: Array<{ tradeDate: string; direction: string; score: number; status: string; decision: string; netQty: number | null; snapshotHash: string }>;
  backtestStatus: string;
  brokerLab?: BrokerLab;
};

const fmt = (n: number | null | undefined, dp = 0) => n == null ? "—" : n.toLocaleString("en-IN", { maximumFractionDigits: dp, minimumFractionDigits: dp });
const sign = (n: number) => (n > 0 ? "+" : "") + fmt(n);
const TABS = ["Broker Analysis", "Overview", "Broker Flow", "Sector", "Technical", "Confirmation History"] as const;

export default function AccumulationStockPage({ params }: { params: Promise<{ symbol: string }> }) {
  const { symbol } = use(params);
  const sym = decodeURIComponent(symbol).toUpperCase();
  const search = useSearchParams();
  const initialPeriod = (search.get("period") as PeriodKey) || "7d";
  const [period, setPeriod] = useState<PeriodKey>(PERIODS.some((p) => p.key === initialPeriod) ? initialPeriod : "7d");
  const [tab, setTab] = useState<(typeof TABS)[number]>("Broker Analysis");
  const cacheKey = `ba:accdetail:${sym}:${period}`;
  const [data, setData] = useState<Detail | null>(() => readCache<Detail>(cacheKey));
  const [loading, setLoading] = useState(() => !readCache<Detail>(cacheKey));
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const key = `ba:accdetail:${sym}:${period}`;
    const cached = readCache<Detail>(key);
    if (cached) setData(cached);
    setLoading(true);
    fetch(`/api/accumulation/stock?symbol=${encodeURIComponent(sym)}&period=${period}`, { cache: "no-store" })
      .then((r) => r.json().then((j) => ({ ok: r.ok, j })))
      .then(({ ok, j }) => {
        if (!alive) return;
        if (!ok) { if (!cached) setErr(j?.errmsg ?? "Failed to load"); return; }
        const next = j as Detail;
        setData(next);
        setErr(null);
        if (next.hasData || !cached) writeCache(key, next);
      })
      .catch((e) => { if (alive && !cached) setErr((e as Error).message); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [sym, period]);

  const o = data?.overview;
  const acc = o?.classification === "ACCUMULATION";
  const color = acc ? "#00cc44" : "#e60000";

  return (
    <main className="mx-auto w-full max-w-[1100px] p-4">
      <Link href="/dashboard" className="text-[11px] font-semibold text-muted hover:text-foreground">← Dashboard</Link>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-bold text-foreground">{sym}</h1>
        <span className="text-[11px] text-muted">Accumulation &amp; Distribution Intelligence</span>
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

      <div className="mt-2 text-[10px] text-muted">
        {data?.latestDate ? `Last verified session: ${data.latestDate}` : "No verified session yet."}
        {data?.isStale ? " · STALE — showing last verified result" : ""}
        {" · Score is not a probability. Weights: BACKTEST PENDING"}
      </div>

      {loading && !data && <p className="mt-6 text-[12px] text-muted">Loading verified broker data…</p>}
      {err && <p className="mt-6 text-[12px] text-down">{err}</p>}
      {data && !data.hasData && (
        <div className="mt-6 rounded-xl border border-border bg-surface p-4 text-[12px] text-muted">
          <span className="font-bold text-foreground">PENDING DATA.</span> No verified per-stock broker rows for {sym} in this window yet. Nothing is fabricated; the last verified result is preserved when it exists.
        </div>
      )}

      {data?.hasData && o && (
        <>
          <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl border border-border bg-surface px-4 py-3">
            <span className="rounded px-2 py-1 text-[11px] font-bold text-white" style={{ background: color }}>{o.classification}</span>
            <span className="text-[12px] font-bold text-foreground">Score {o.score} · {o.scoreBand}</span>
            <span className="text-[11px] text-muted">Confidence {o.confidence} · {o.status}</span>
            <span className="text-[11px] text-muted">Gross buy qty {fmt(data?.brokerFlow?.totals?.grossBuyQty ?? 0)}</span>
            <span className="text-[11px] text-muted">Backtest: {o.backtestStatus}</span>
          </div>

          <div className="mt-3 flex gap-1 overflow-x-auto" role="tablist" aria-label="Sections">
            {TABS.map((t) => (
              <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
                className="whitespace-nowrap rounded-md px-3 py-1.5 text-[11px] font-bold"
                style={tab === t ? { background: "#172033", color: "#fff" } : { background: "var(--surface-2)", color: "var(--muted)" }}>
                {t}
              </button>
            ))}
          </div>

          {tab === "Broker Analysis" && (
            data.brokerLab ? (
              <BrokerFlowLab lab={data.brokerLab} period={period} />
            ) : (
              <p className="mt-3 rounded-xl border border-border bg-surface p-4 text-[11px] text-muted">
                ब्रोकर विश्लेषण डाटा उपलब्ध छैन। थप verified ब्रोकर डाटा आवश्यक छ।
              </p>
            )
          )}

          {tab === "Overview" && (
            <section className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-4">
              {[
                ["Phase start", o.phaseStart ?? "—"],
                ["Phase duration", `${o.phaseDurationSessions} session(s)`],
                ["Phase", o.phase],
                ["Confirmations", String(o.confirmations)],
                ["Weakening", String(o.weakeningSessions)],
                ["Conflicting", String(o.conflictingSessions)],
                ["Net amount", `Rs. ${fmt(o.netAmt)}`],
                ["Broker balance", o.participation?.balance == null ? "—" : `${o.participation.balance}% (${o.participation.lean})`],
                ["Buy-side brokers", o.participation?.buySidePct == null ? "—" : `${o.participation.buySidePct}%`],
                ["Top-2 buy share", o.concentration?.top2BuySharePct == null ? "—" : `${o.concentration.top2BuySharePct}%`],
                ["Top-2 sell share", o.concentration?.top2SellSharePct == null ? "—" : `${o.concentration.top2SellSharePct}%`],
                ["Price confirm", o.priceConfirm],
                ["Volume confirm", o.volumeConfirm === "unavailable" ? "Unavailable" : o.volumeConfirm],
                ["Sector confirm", o.sectorConfirm],
                ["Market change", o.marketChangePct == null ? "—" : `${o.marketChangePct}%`],
                ["Data quality", data.isStale ? "Stale — last verified kept" : "Verified"],
              ].map(([k, v]) => (
                <div key={k} className="rounded-xl border border-border bg-surface px-3 py-2">
                  <div className="text-[9px] font-bold uppercase text-muted">{k}</div>
                  <div className="text-[12px] font-bold text-foreground">{v}</div>
                </div>
              ))}
            </section>
          )}

          {tab === "Broker Flow" && (
            <section className="mt-3 grid gap-2 lg:grid-cols-2">
              <BrokerTable title="Top Buyers (by gross buy quantity)" rows={data.brokerFlow.buyers} sym={sym} period={period} />
              <BrokerTable title="Top Sellers (by gross sell quantity)" rows={data.brokerFlow.sellers} sym={sym} period={period} />
              <div className="rounded-xl border border-border bg-surface p-3 lg:col-span-2">
                <h2 className="text-[12px] font-bold text-foreground">Daily broker flow</h2>
                <table className="mt-2 w-full text-[11px]">
                  <thead><tr className="text-left text-muted"><th className="py-1">Date</th><th>Gross buy</th><th>Gross sell</th><th>Net</th><th>Net buyers</th><th>Net sellers</th></tr></thead>
                  <tbody>
                    {data.brokerFlow.daily.map((d) => (
                      <tr key={d.date} className="border-t border-border/40">
                        <td className="py-1">{d.date}</td><td>{fmt(d.grossBuyQty)}</td><td>{fmt(d.grossSellQty)}</td>
                        <td style={{ color: d.netQty >= 0 ? "#00cc44" : "#e60000" }}>{sign(d.netQty)}</td>
                        <td>{d.netBuyers}</td><td>{d.netSellers}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="mt-2 text-[10px] text-muted">Stock net quantity is ~0 by construction: every buy has a seller. Direction comes from broker-count balance and concentration, not stock net. A broker can appear in both lists. Broker activity aggregates many clients; it is not one investor.</p>
              </div>
            </section>
          )}

          {tab === "Sector" && (
            <section className="mt-3 rounded-xl border border-border bg-surface p-4 text-[12px] text-foreground">
              <p><b>Sector:</b> {data.sector.sector ?? "Unavailable"} {data.sector.subSector ? `(${data.sector.subSector})` : ""}</p>
              <p className="mt-1"><b>Status:</b> {data.sector.status} · <b>Sector change:</b> {data.sector.sectorChangePct == null ? "—" : `${data.sector.sectorChangePct}%`} · <b>Relative strength:</b> {data.sector.relativeStrengthPct == null ? "—" : `${data.sector.relativeStrengthPct}%`}</p>
              <p className="mt-1 text-muted">{data.sector.coverageNote}. Participation: {data.sector.participation ?? "—"} symbols.</p>
            </section>
          )}

          {tab === "Technical" && (
            <section className="mt-3 rounded-xl border border-border bg-surface p-4 text-[12px] text-foreground">
              <p><b>RSI (14):</b> {data.technical.rsi == null ? "Unavailable" : fmt(data.technical.rsi, 1)} · <b>MACD:</b> {data.technical.macd ? `${fmt(data.technical.macd.macd, 2)} (signal ${fmt(data.technical.macd.signal, 2)})` : "Unavailable"}</p>
              <p className="mt-1"><b>SMA20:</b> {fmt(data.technical.sma20, 1)} · <b>SMA50:</b> {fmt(data.technical.sma50, 1)} · <b>EMA20:</b> {fmt(data.technical.ema20, 1)}</p>
              <p className="mt-1"><b>Support (60d low):</b> {fmt(data.technical.support, 1)} · <b>Resistance (60d high):</b> {fmt(data.technical.resistance, 1)} · <b>Last close:</b> {fmt(data.technical.lastClose, 1)}</p>
              <p className="mt-1 text-muted">{data.technical.status}. {data.technical.volumeAvailable ? "" : "Volume is unavailable, so volume-based confidence stays reduced."}</p>
              <Link href={`/chart?symbol=${encodeURIComponent(sym)}`} className="mt-2 inline-block rounded-md bg-[#172033] px-3 py-1.5 text-[11px] font-bold text-white">Open full chart</Link>
            </section>
          )}

          {tab === "Confirmation History" && (
            <section className="mt-3 rounded-xl border border-border bg-surface p-3">
              <h2 className="text-[12px] font-bold text-foreground">Session decisions (replayed)</h2>
              <table className="mt-2 w-full text-[11px]">
                <thead><tr className="text-left text-muted"><th className="py-1">Date</th><th>Gross buy</th><th>Gross sell</th><th>Net</th><th>Decision</th></tr></thead>
                <tbody>
                  {data.history.map((h) => (
                    <tr key={h.date} className="border-t border-border/40">
                      <td className="py-1">{h.date}</td><td>{fmt(h.grossBuyQty)}</td><td>{fmt(h.grossSellQty)}</td><td>{sign(h.netQty)}</td><td className="font-semibold">{h.decision}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <h3 className="mt-4 text-[12px] font-bold text-foreground">Persisted decisions</h3>
              {data.persisted.length === 0 ? (
                <p className="mt-1 text-[11px] text-muted">No persisted snapshot decisions yet. A decision is saved once per new verified snapshot per stock.</p>
              ) : (
                <table className="mt-2 w-full text-[11px]">
                  <thead><tr className="text-left text-muted"><th className="py-1">Date</th><th>Direction</th><th>Score</th><th>Status</th><th>Decision</th></tr></thead>
                  <tbody>
                    {data.persisted.map((p, i) => (
                      <tr key={`${p.tradeDate}-${p.snapshotHash}-${i}`} className="border-t border-border/40">
                        <td className="py-1">{p.tradeDate}</td><td>{p.direction}</td><td>{p.score}</td><td>{p.status}</td><td className="font-semibold">{p.decision}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          )}
        </>
      )}
    </main>
  );
}

function BrokerTable({ title, rows, sym, period }: { title: string; rows: Broker[]; sym: string; period: PeriodKey }) {
  return (
    <div className="rounded-xl border border-border bg-surface p-3">
      <h2 className="text-[12px] font-bold text-foreground">{title}</h2>
      <table className="mt-2 w-full text-[11px]">
        <thead><tr className="text-left text-muted"><th className="py-1">Broker</th><th>Buy qty</th><th>Sell qty</th><th>Net qty</th></tr></thead>
        <tbody>
          {rows.map((b) => (
            <tr key={b.brokerId} className="border-t border-border/40">
              <td className="py-1">
                <Link href={`/accumulation/${encodeURIComponent(sym)}/broker/${encodeURIComponent(b.brokerId)}?period=${period}`} className="font-bold text-foreground hover:underline">
                  Broker {b.brokerId}
                </Link>
              </td>
              <td>{fmt(b.buyQty)}</td><td>{fmt(b.sellQty)}</td>
              <td style={{ color: b.netQty >= 0 ? "#00cc44" : "#e60000" }}>{sign(b.netQty)}</td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={4} className="py-2 text-muted">No broker rows in this window.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
