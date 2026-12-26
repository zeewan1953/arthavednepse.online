"use client";
import { useEffect, useState } from "react";
import PriceActionChart from "@/components/price-action/PriceActionChart";
import PriceActionTabs, { type Tab } from "@/components/price-action/PriceActionTabs";
import PriceActionScanner from "@/components/price-action/PriceActionScanner";

const TIMEFRAMES = ["Daily", "Weekly", "Monthly"];

export default function TrendMomentumPage() {
  const [tf, setTf] = useState("Daily");
  const [symbol, setSymbol] = useState("NABIL");
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("Dashboard");

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setErr(null);
    (async () => {
      try {
        const res = await fetch(`/api/price-action/trend?symbol=${encodeURIComponent(symbol)}&tf=${tf}`, { cache: "no-store", credentials: "include" });
        const j = await res.json();
        if (!alive) return;
        if (!res.ok || j.s !== "ok") throw new Error(j.error || "No data");
        setData(j);
      } catch (e) {
        if (!alive) return;
        setErr((e as Error)?.message ?? "Failed");
        setData(null);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [tf, symbol]);

  const fmt = (v: any) => (v == null ? "—" : (typeof v === "number" ? v.toFixed(2) : String(v)));

  const kpis = data ? [
    { label: "Close", value: fmt(data.close) },
    { label: "EMA 20", value: fmt(data.ema20) },
    { label: "EMA 50", value: fmt(data.ema50) },
    { label: "EMA 200", value: fmt(data.ema200) },
    { label: "RSI 14", value: fmt(data.rsi) },
    { label: "MACD", value: fmt(data.macd) },
    { label: "Signal", value: fmt(data.macdSignal) },
    { label: "Histogram", value: fmt(data.macdHist) },
    { label: "ADX 14", value: fmt(data.adx) },
    { label: "+DI", value: fmt(data.plusDi) },
    { label: "-DI", value: fmt(data.minusDi) },
    { label: "ROC 12", value: fmt(data.roc) },
    { label: "ATR 14", value: fmt(data.atr) },
    { label: "Trend Bias", value: data.trendBias ?? "—" },
    { label: "Bars", value: String(data.bars ?? 0) },
  ] : [];

  return (
    <div className="mx-auto max-w-[1200px] px-3 py-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[18px] font-bold text-foreground">Trend & Momentum</h1>
          <p className="text-[11px] text-muted">Price Action System · EMA, RSI, MACD, ADX, ROC</p>
        </div>
        <div className="flex items-center gap-2">
          <select value={symbol} onChange={(e) => setSymbol(e.target.value)} className="h-8 rounded-md border border-border bg-background px-2 text-xs">
            <option>NABIL</option><option>ADBL</option><option>NICA</option><option>HDL</option>
          </select>
          <div className="flex items-center gap-1 rounded-lg border border-border bg-surface p-0.5">
            {TIMEFRAMES.map((t) => (
              <button key={t} onClick={() => setTf(t)} className={`rounded-md px-3 py-1 text-[11px] font-semibold ${tf === t ? "bg-primary text-white" : "text-muted hover:text-foreground"}`}>{t}</button>
            ))}
          </div>
        </div>
      </div>
      <PriceActionTabs active={tab} onChange={setTab} />
      {tab === "Dashboard" && <>
      <div className="mb-3"><PriceActionChart symbol={symbol} tf={tf} height={280} system="trend" /></div>
      {loading && <div className="py-6 text-center text-[12px] text-muted">Loading…</div>}
      {err && <div className="py-4 text-center text-[12px] text-down">{err}</div>}
      {!loading && !err && data && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          {kpis.map((k) => (
            <div key={k.label} className="rounded-lg border border-border bg-surface px-3 py-2">
              <div className="text-[9px] font-bold uppercase tracking-wider text-muted">{k.label}</div>
              <div className="text-[13px] font-bold tabular-nums text-foreground">{k.value}</div>
            </div>
          ))}
        </div>
      )}
      </>}
      {tab === "Chart" && <div className="mb-3"><PriceActionChart symbol={symbol} tf={tf} height={420} system="trend" /></div>}
      {tab === "Scanner" && <PriceActionScanner system="trend-momentum" tf={tf} />}
      {tab === "Signals" && <div className="py-4 text-[12px] text-muted">Trend signals — see Scanner tab.</div>}
    </div>
  );
}
