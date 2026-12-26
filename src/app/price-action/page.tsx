"use client";
import Link from "next/link";

const SYSTEMS = [
  { id: "overview", name: "Overview", color: "#245BD1", desc: "Market Price Action strength overview" },
  { id: "structure", name: "Structure", color: "#078D78", desc: "Swings, BOS, CHoCH, MSS" },
  { id: "smart-money", name: "Smart Money", color: "#7946C5", desc: "FVG, OB, liquidity, ICT" },
  { id: "candles", name: "Candles", color: "#C47712", desc: "Candlestick & chart patterns" },
  { id: "zones", name: "Zones", color: "#C02F75", desc: "Support, resistance, supply/demand" },
  { id: "volume-flow", name: "Volume & Flow", color: "#087EAF", desc: "VPA, volume profile, VWAP" },
  { id: "fibonacci", name: "Fibonacci", color: "#5155C6", desc: "Retracement, extension, confluence" },
  { id: "mtf-scanner", name: "MTF & Scanner", color: "#48576D", desc: "Multi-timeframe alignment" },
  { id: "trend-momentum", name: "Trend & Momentum", color: "#087F75", desc: "EMA, RSI, MACD, ADX" },
  { id: "breakout-retest", name: "Breakout & Retest", color: "#245BD1", desc: "Breakout detection & retest" },
  { id: "chart-patterns", name: "Chart Patterns", color: "#A34C9C", desc: "Triangles, flags, wedges" },
  { id: "wyckoff", name: "Wyckoff Method", color: "#B46B20", desc: "Accumulation & distribution" },
  { id: "market-profile", name: "Market Profile", color: "#1479A7", desc: "TPO, POC, value area" },
  { id: "volatility-range", name: "Volatility & Range", color: "#7650B8", desc: "ATR, NR4, NR7, squeeze" },
  { id: "risk-trade-plan", name: "Risk & Trade Plan", color: "#B43F4C", desc: "Entry, SL, targets, sizing" },
  { id: "backtest-performance", name: "Backtest & Performance", color: "#357A4B", desc: "Strategy backtest & metrics" },
];

export default function PriceActionPage() {
  return (
    <div className="mx-auto max-w-[1200px] px-3 py-4">
      <div className="mb-4">
        <h1 className="text-[18px] font-bold text-foreground">Price Action</h1>
        <p className="text-[11px] text-muted">Action NEPSE · Ultimate Price Action Suite</p>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
        {SYSTEMS.map((s) => (
          <Link
            key={s.id}
            href={`/price-action/${s.id}`}
            className="group rounded-lg border border-border bg-surface p-3 transition hover:border-primary/60"
          >
            <div className="mb-1 flex items-center gap-2">
              <span className="h-2 w-2 rounded-full" style={{ background: s.color }} />
              <span className="text-[12px] font-bold text-foreground">{s.name}</span>
            </div>
            <div className="text-[10px] text-muted">{s.desc}</div>
          </Link>
        ))}
      </div>
    </div>
  );
}
