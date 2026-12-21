"use client";
import { useEffect, useState } from "react";

type Resp = {
  symbol: string;
  signal: string | null;
  reasons: string[];
  regime: { regime: string; strategy: string } | null;
  mercury: { type: string; status: string }[];
  venus: { name: string; status: string }[];
  candleCount: number;
  evaluatedAt?: number;
};

type Health = {
  dataFresh: boolean;
  quality?: { stale?: boolean; sourceReliability?: number } | null;
  lastRun?: { status: string; completed_at: number | null } | null;
  checkedAt: number;
};

export default function CombinedIntelligencePanel({ symbol = "ADBL" }: { symbol?: string }) {
  const [data, setData] = useState<Resp | null>(null);
  const [health, setHealth] = useState<Health | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let alive = true;
    setLoading(true);
    Promise.all([
      fetch(`/api/monitor/signals?symbol=${encodeURIComponent(symbol)}`).then((r) => (r.ok ? r.json() : null)),
      fetch("/api/monitor/health").then((r) => (r.ok ? r.json() : null)),
    ]).then(([d, h]) => {
      if (!alive) return;
      setData(d);
      setHealth(h);
    }).catch(() => { if (alive) { setData(null); setHealth(null); } }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [symbol]);
  const detectedMercury = data?.mercury?.filter((e) => e.status === "DETECTED").length ?? 0;
  const detectedVenus = data?.venus?.filter((f) => f.status === "DETECTED").length ?? 0;
  const totalConfirmed = detectedMercury + detectedVenus;
  const volumeConfirm = (data?.mercury ?? []).some((e) => e.status === "DETECTED" && (e.type === "HIGH_VOLUME_SPIKE" || e.type === "UNUSUAL_VOLUME_EXPANSION"));
  const liquidityConfirm = (data?.venus ?? []).some((f) => f.status === "DETECTED" && (f.name === "Liquidity Sweep" || f.name === "Buy-side Liquidity" || f.name === "Sell-side Liquidity"));
  const riskStatus = health?.dataFresh ? "OK" : "STALE";
  const lastUpdated = data?.evaluatedAt ? new Date(data.evaluatedAt).toLocaleTimeString() : (health?.checkedAt ? new Date(health.checkedAt).toLocaleTimeString() : "—");
  return (
    <div className="rounded-xl border border-white/10 bg-white/5 p-3 text-xs">
      <div className="mb-2 flex items-center justify-between">
        <span className="font-semibold text-white/90">Combined Intelligence</span>
        <span className="rounded bg-white/10 px-2 py-0.5 text-[10px] text-white/80">{data?.signal ?? "—"}</span>
      </div>
      {loading && <div className="text-white/50">Loading…</div>}
      {!loading && data && (
        <div className="space-y-1">
          <div className="text-white/70">Mercury Confirmation: {detectedMercury}/{data.mercury?.length ?? 0}</div>
          <div className="text-white/70">Venus Confirmation: {detectedVenus}/{data.venus?.length ?? 0}</div>
          <div className="text-white/70">Combined Signal Status: {data.signal ?? "—"}</div>
          <div className="text-white/70">Market Regime: {data.regime?.regime ?? "—"}</div>
          <div className="text-white/70">Volume Confirmation: {volumeConfirm ? "YES" : "NO"}</div>
          <div className="text-white/70">Liquidity Confirmation: {liquidityConfirm ? "YES" : "NO"}</div>
          <div className="text-white/70">Risk Status: {riskStatus}</div>
          <div className="text-white/70">Total Confirmed Signals: {totalConfirmed}</div>
          <div className="text-white/70">Last Updated: {lastUpdated}</div>
          <div className="text-white/70">Data Freshness: {health?.dataFresh ? "FRESH" : "STALE"}</div>
          <div className="text-white/70">Candles: {data.candleCount}</div>
          {data.reasons?.length ? <div className="text-[10px] text-white/40">{data.reasons.join("; ")}</div> : null}
        </div>
      )}
    </div>
  );
}
