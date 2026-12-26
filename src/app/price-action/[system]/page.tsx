"use client";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";

const SYSTEM_META: Record<string, { name: string; color: string }> = {
  overview: { name: "Overview", color: "#245BD1" },
  structure: { name: "Structure", color: "#078D78" },
  "smart-money": { name: "Smart Money", color: "#7946C5" },
  candles: { name: "Candles", color: "#C47712" },
  zones: { name: "Zones", color: "#C02F75" },
  "volume-flow": { name: "Volume & Flow", color: "#087EAF" },
  fibonacci: { name: "Fibonacci", color: "#5155C6" },
  "mtf-scanner": { name: "MTF & Scanner", color: "#48576D" },
  "trend-momentum": { name: "Trend & Momentum", color: "#087F75" },
  "breakout-retest": { name: "Breakout & Retest", color: "#245BD1" },
  "chart-patterns": { name: "Chart Patterns", color: "#A34C9C" },
  wyckoff: { name: "Wyckoff Method", color: "#B46B20" },
  "market-profile": { name: "Market Profile", color: "#1479A7" },
  "volatility-range": { name: "Volatility & Range", color: "#7650B8" },
  "risk-trade-plan": { name: "Risk & Trade Plan", color: "#B43F4C" },
  "backtest-performance": { name: "Backtest & Performance", color: "#357A4B" },
};

const TIMEFRAMES = ["Daily", "Weekly", "Monthly"];

export default function PriceActionSystemPage() {
  const params = useParams();
  const slug = String(params?.system ?? "");
  const meta = SYSTEM_META[slug] ?? { name: slug, color: "#245BD1" };
  const [tf, setTf] = useState("Daily");
  const [symbol, setSymbol] = useState("NABIL");

  return (
    <div className="mx-auto max-w-[1200px] px-3 py-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="h-3 w-3 rounded-full" style={{ background: meta.color }} />
          <div>
            <h1 className="text-[18px] font-bold text-foreground">{meta.name}</h1>
            <p className="text-[11px] text-muted">Price Action System · {slug}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <select value={symbol} onChange={(e) => setSymbol(e.target.value)} className="h-8 rounded-md border border-border bg-background px-2 text-xs">
            <option value="NABIL">NABIL</option>
            <option value="ADBL">ADBL</option>
            <option value="NICA">NICA</option>
          </select>
          <div className="flex items-center gap-1 rounded-lg border border-border bg-surface p-0.5">
            {TIMEFRAMES.map((t) => (
              <button key={t} onClick={() => setTf(t)} className={`rounded-md px-3 py-1 text-[11px] font-semibold ${tf === t ? "bg-primary text-white" : "text-muted hover:text-foreground"}`}>
                {t}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {["Status", "Last Updated", "Data", "Coverage"].map((k) => (
          <div key={k} className="rounded-lg border border-border bg-surface px-3 py-2">
            <div className="text-[9px] font-bold uppercase tracking-wider text-muted">{k}</div>
            <div className="text-[12px] font-bold text-foreground">—</div>
          </div>
        ))}
      </div>

      <div className="rounded-lg border border-border bg-surface p-6 text-center text-[12px] text-muted">
        Workspace for <span className="font-semibold text-foreground">{meta.name}</span> is being built. Calculation engine and dedicated views will be added per the specification.
        <br />
        <span className="text-[10px]">Data status: Pending · No fabricated values shown.</span>
      </div>
    </div>
  );
}
