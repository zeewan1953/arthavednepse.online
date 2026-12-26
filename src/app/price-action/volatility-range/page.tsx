"use client";
import { useEffect, useState } from "react";
import PriceActionChart from "@/components/price-action/PriceActionChart";
import PriceActionTabs, { type Tab } from "@/components/price-action/PriceActionTabs";
import PriceActionScanner from "@/components/price-action/PriceActionScanner";

const TIMEFRAMES = ["Daily", "Weekly", "Monthly"];

export default function VolatilityRangePage() {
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
        const res = await fetch(`/api/price-action/volatility?symbol=${encodeURIComponent(symbol)}&tf=${tf}`, { cache: "no-store", credentials: "include" });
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
    { label: "ATR 14", value: fmt(data.atr14) },
    { label: "ATR %", value: data.atrPct != null ? data.atrPct.toFixed(2) + "%" : "—" },
    { label: "ATR 50", value: fmt(data.atr50) },
    { label: "Last Range", value: fmt(data.lastRange) },
    { label: "NR4", value: data.nr4 ? "Yes" : "No" },
    { label: "NR7", value: data.nr7 ? "Yes" : "No" },
    { label: "Compression", value: data.compression ? "Yes" : "No" },
    { label: "Expansion", value: data.expansion ? "Yes" : "No" },
    { label: "Bars", value: String(data.bars ?? 0) },
  ] : [];

  return (
    <div className="mx-auto max-w-[1200px] px-3 py-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[18px] font-bold text-foreground">Volatility & Range</h1>
          <p className="text-[11px] text-muted">Price Action System · ATR, NR4, NR7, squeeze, expansion</p>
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
      <div className="mb-3"><PriceActionChart symbol={symbol} tf={tf} height={280} system="volatility" /></div>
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
      {tab === "Chart" && <div className="mb-3"><PriceActionChart symbol={symbol} tf={tf} height={420} system="volatility" /></div>}
      {tab === "Scanner" && <PriceActionScanner system="volatility-range" tf={tf} />}
      {tab === "Signals" && <div className="py-4 text-[12px] text-muted">Volatility signals — see Scanner tab.</div>}
    </div>
  );
}
