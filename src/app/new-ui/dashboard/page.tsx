"use client";

import { useState, useEffect, useMemo } from "react";
import { usePoll } from "@/lib/useLive";
import Link from "next/link";
import type { LiveMarketData, MarketStatus, NepseIndex, NepseSubIndex } from "@/lib/types";
import { npr, compact, pct } from "@/lib/format";

// ─── Types ───────────────────────────────────────────────────────────────────
type Mover = { symbol: string; ltp: number; points: number; percentage: number; category?: string };

type MoversResp = {
  gainers: Mover[];
  losers: Mover[];
  volume: Mover[];
  turnover: Mover[];
};

// ─── Format helpers ──────────────────────────────────────────────────────────
const fmt = (n: number, dp = 2) =>
  n.toLocaleString("en-IN", { minimumFractionDigits: dp, maximumFractionDigits: dp });
const cr = (n: number) => `Rs. ${(n / 1e7).toFixed(2)} Cr`;
const int = (n: number) => Math.round(n).toLocaleString("en-IN");
const chgCls = (n: number) => (n > 0 ? "text-profit" : n < 0 ? "text-loss" : "text-text-disabled");

// ─── Live Ticker ────────────────────────────────────────────────────────────
function Ticker({ stocks }: { stocks: LiveMarketData[] }) {
  if (!stocks.length) return null;
  const items = stocks.slice(0, 20);
  return (
    <div className="flex h-6 items-center gap-4 overflow-x-auto whitespace-nowrap border-b border-border bg-neutral px-4 text-xs scrollbar-hide">
      {items.map((s) => {
        const pct = s.percentageChange ?? 0;
        return (
          <Link
            key={s.symbol}
            href={`/stock/${s.symbol}`}
            className="flex items-center gap-2 shrink-0 hover:opacity-60 transition opacity-70"
          >
            <span className="font-medium text-text-disabled">{s.symbol}</span>
            <span className="text-text-disabled">{fmt(s.lastTradedPrice ?? 0, 2)}</span>
            <span className={`font-semibold ${chgCls(pct)} text-[9px]`}>
              {pct > 0 ? "+" : ""}{fmt(pct, 2)}%
            </span>
          </Link>
        );
      })}
    </div>
  );
}

// ─── Index Card ────────────────────────────────────────────────────────────
function IndexCard({
  title, value, change, changePct, subtitle,
}: { title: string; value: number; change: number; changePct: number; subtitle: string }) {
  return (
    <div className="rounded-xl border border-border bg-neutral p-5 backdrop-blur-sm transition-shadow hover:shadow-lg">
      <div className="flex items-between justify-between">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wider text-muted">{title}</p>
          <p className="text-3xl font-extrabold text-text-disabled tabular-nums">{fmt(value, 2)}</p>
          <p className="text-[11px] mt-1">{subtitle}</p>
        </div>
        <div className="flex items-center gap-2">
          {change > 0 ? (
            <span className="text-profit text-[10px] font-bold">▲ {fmt(change, 2)} ({fmt(changePct, 2)}%)</span>
          ) : change < 0 ? (
            <span className="text-loss text-[10px] font-bold">▼ {fmt(Math.abs(change), 2)} ({fmt(Math.abs(changePct), 2)}%)</span>
          ) : (
            <span className="text-text-disabled text-[10px] font-bold">0.00 (0.00%)</span>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Movers Panel ──────────────────────────────────────────────────────────
function MoversPanel({ movers }: { movers: Mover[] }) {
  if (!movers.length) return null;
  return (
    <div className="rounded-xl border border-border bg-neutral p-4 mb-4">
      <p className="text-[10px] font-semibold uppercase tracking-wider text-muted">Top Movers</p>
      <div className="space-y-1.5">
        {movers.slice(0, 8).map((m, i) => {
          const pct = m.percentage;
          return (
            <Link
              key={m.symbol}
              href={`/stock/${m.symbol}`}
              className="flex items-center justify-between px-3 py-1.5 rounded border border-border hover:border-border hover:bg-neutral/30 transition"
            >
              <span className="text-sm font-medium text-text-disabled truncate">{m.symbol}</span>
              <span className="text-right text-[9px] font-semibold">
                {pct >= 0 ? "+" : ""}{pct.toFixed(1)}%
              </span>
            </Link>
          );
        })}
      </div>
    </div>
  );
}

// ─── Main Dashboard ────────────────────────────────────────────────────────
export default function NewDashboard() {
  const status = usePoll<MarketStatus>("/api/market-status", 30_000);
  const indices = usePoll<{ index: NepseIndex[]; subIndices: NepseSubIndex[] }>("/api/indices", 30_000);
  const live = usePoll<{ data: LiveMarketData[]; count: number }>("/api/live", 30_000);
  const [movers, setMovers] = useState<MoversResp | null>(null);
  const [news, setNews] = useState<Array<{ id: string; title: string; image: string; category: string; time: string }>>([]);

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const nepse = indices.data?.index?.find((i) => i.index === "NEPSE Index");
  const sensitive = indices.data?.subIndices?.find((i) => i.index?.includes("Sensitive"));
  const floatIdx = indices.data?.subIndices?.find((i) => i.index?.includes("Float"));
  const open = status.data?.isOpen?.toUpperCase() === "OPEN";
  const liveData = live.data?.data ?? [];

  const adv = liveData.filter((x) => x.percentageChange > 0).length;
  const dec = liveData.filter((x) => x.percentageChange < 0).length;
  const unc = liveData.filter((x) => x.percentageChange === 0).length;
  const totalVol = liveData.reduce((acc, x) => acc + x.totalTradeQuantity, 0);
  const totalVal = liveData.reduce((acc, x) => acc + x.totalTradeValue, 0);

  useEffect(() => {
    fetch("/api/movers")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.gainers && d?.losers) {
          setMovers({ gainers: d.gainers.slice(0, 5), losers: d.losers.slice(0, 5), volume: [], turnover: [] });
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    fetch("/api/news")
      .then((r) => r.json())
      .then((d) => {
        if (d?.news) setNews(d.news.slice(0, 5));
      })
      .catch(() => {});
  }, []);

  const topGainers = movers?.gainers ?? [];
  const topLosers = movers?.losers ?? [];

  return (
    <div className="min-h-screen bg-neutral text-text-disabled">
      {/* ── Overlay Sidebar ── */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-40 bg-neutral/80 backdrop-blur-xl" onClick={() => setSidebarOpen(false)} />
      )}

      {/* ── Header ── */}
      <header className="border-b border-border bg-neutral/80 backdrop-blur-md sticky top-0 z-50">
        <div className="max-w-[1600px] mx-auto px-5 py-3.5">
          <div className="flex items-center justify-between gap-3">
            {/* Brand */}
            <div className="flex items-center gap-2">
              <Link href="/new-ui/dashboard" className="flex items-center gap-1.5">
                <div className="w-8 h-8 rounded bg-neutral border border-border flex items-center justify-center">
                  <span className="text-2xl font-extrabold text-info">▲</span>
                </div>
                <div>
                  <span className="text-lg font-extrabold tracking-tight">ARTHAVED NEPSE</span>
                  <span className="text-[10px] text-muted uppercase tracking-wider">Smart Analytics · Better Decisions</span>
                </div>
              </Link>
              <button
                onClick={() => setSidebarOpen(!sidebarOpen)}
                className="md:hidden w-10 h-10 rounded-lg border border-border bg-neutral text-text-disabled hover:text-info hover:border-info transition"
                aria-label="Open sidebar">
                ☰
              </button>
            </div>

            {/* Market Status */}
            <div className="flex items-center gap-2 px-3 py-1.5 rounded bg-neutral/30 border border-border text-[9px] font-semibold">
              <span className={`w-1.5 h-1.5 rounded-full ${open ? "bg-info" : "bg-loss"}`} />
              <span className="shrink-0">{open ? "Live Market" : "Market Closed"}</span>
            </div>

            {/* Search */}
            <div className="flex-1 max-w-md">
              <div className="relative">
                <input
                  type="text"
                  placeholder="Search stock… (e.g. NABIL, NICA, etc.)"
                  className="w-full px-4 py-2 rounded-lg border border-border bg-neutral text-sm text-text-disabled outline-none focus:border-info placeholder-muted transition-colors"
                />
                <button className="absolute right-3 top-1/2 -translate-y-1/2 text-muted hover:text-info">
                  🔍
                </button>
              </div>
            </div>
          </div>
        </div>
      </header>

      {/* ── Main Content ── */}
      <main className="max-w-[1600px] mx-auto p-5 pb-10">
        
        {/* Row 1: Primary Stats */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
          <IndexCard
            title="NEPSE Index"
            value={nepse ? nepse.currentValue ?? 0 : 0}
            change={nepse?.change ?? 0}
            changePct={nepse?.perChange ?? 0}
            subtitle="Primary market index"
          />
          <IndexCard
            title="Sensitive Index"
            value={sensitive ? sensitive.currentValue ?? 0 : 0}
            change={sensitive?.change ?? 0}
            changePct={sensitive?.perChange ?? 0}
            subtitle="Sensitive sector"
          />
          <IndexCard
            title="Float Index"
            value={floatIdx ? floatIdx.currentValue ?? 0 : 0}
            change={floatIdx?.change ?? 0}
            changePct={floatIdx?.perChange ?? 0}
            subtitle="Float-adjusted"
          />
          <IndexCard
            title="Total Turnover"
            value={totalVal > 0 ? totalVal / 1e7 : 0}
            change={open ? adv : 0}
            changePct={open ? ((adv / Math.max(liveData.length, 1)) * 100) : 0}
            subtitle="Daily turnover (Rs Cr)"
          />
        </div>

        {/* Row 2: Dual Panels - Chart + Overview */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
          {/* Live Chart Panel */}
          <div className="rounded-2xl border border-border bg-neutral p-6 backdrop-blur-sm">
            <div className="flex items-between justify-between mb-4">
              <h3 className="text-lg font-bold text-text-disabled">Live NEPSE Index</h3>
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-info" />
                <span className="text-[9px] text-muted">Live Chart</span>
              </div>
            </div>
            
            <div className="h-64 relative rounded-xl border border-border bg-neutral overflow-hidden mb-4">
              {[2680, 2695, 2710, 2690, 2705, 2720, 2735, 2728, 2740, 2732, 2736, 2730].map((v, i) => (
                <div key={i} className="flex flex-col items-center gap-1 w-full">
                  <div
                    className={`w-full rounded-t ${
                      v > 2720 ? "bg-info/30" : v > 2700 ? "bg-info/20" : "bg-neutral/20"
                    }`}
                    style={{ height: `${((v - 2680) / 60) * 100}%` }}
                  />
                  <span className="text-[8px] text-muted text-center">{i % 2 === 0 ? `${i}:00` : ""}</span>
                </div>
              ))}
            </div>
            
            <div className="flex items-center justify-between text-[9px] text-text-disabled">
              <span>O 2,688.20</span>
              <span>H 2,740.50</span>
              <span>L 2,685.10</span>
              <span className="font-bold text-info">C 2,733.62</span>
              <span>Vol: 12.75 Ar</span>
            </div>
          </div>

          {/* Market Overview Panel */}
          <div className="rounded-2xl border border-border bg-neutral p-6 backdrop-blur-sm">
            <h3 className="text-lg font-bold text-text-disabled mb-4">Market Overview</h3>
            <div className="space-y-3">
              <div className="flex justify-between">
                <span className="text-info font-semibold">Advances</span>
                <span className="font-bold text-info">{adv} ({((adv / Math.max(liveData.length, 1)) * 100).toFixed(1)}%)</span>
              </div>
              <div className="flex justify-between">
                <span className="text-loss font-semibold">Declines</span>
                <span className="font-bold text-loss">{dec} ({(dec / Math.max(liveData.length, 1)) * 100}.0%)</span>
              </div>
              <div className="flex justify-between">
                <span className="text-text-disabled font-semibold">Unchanged</span>
                <span className="font-bold text-text-disabled">{unc}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Row 3: Top Gainers / Top Losers */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
          <MoversPanel movers={topGainers} />
          <MoversPanel movers={topLosers} />
        </div>

        {/* Row 4: Key Metrics */}
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-4 mb-6">
          <div className="rounded-xl border border-border bg-neutral p-4 backdrop-blur-sm">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted">Total Volume</p>
            <p className="text-3xl font-extrabold text-text-disabled tabular-nums mt-1">{fmt(totalVol)}</p>
            <p className="text-[10px] text-muted">Shares traded</p>
          </div>
          <div className="rounded-xl border border-border bg-neutral p-4 backdrop-blur-sm">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted">Total Transactions</p>
            <p className="text-3xl font-extrabold text-text-disabled tabular-nums mt-1">{liveData.length}</p>
            <p className="text-[10px] text-muted">Trade count</p>
          </div>
          <div className="rounded-xl border border-border bg-neutral p-4 backdrop-blur-sm">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted">Market Breadth</p>
            <p className="text-3xl font-extrabold text-text-disabled mt-1">
              <span className="text-profit">{adv} up</span>
              <span className="text-loss">{dec} dn</span>
              <span className="text-text-disabled">{unc} nc</span>
            </p>
            <p className="text-[10px] text-muted">Adv/Dec/Unchanged</p>
          </div>
          <div className="rounded-xl border border-border bg-neutral p-4 backdrop-blur-sm">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted">Sentiment</p>
            <p className={`text-2xl font-bold ${open ? "text-info" : "text-loss"} mt-1`}>
              {open ? "Bullish" : "Closed"}
            </p>
            <p className="text-[10px] text-muted">{open ? "Market Open" : "Market Closed"}</p>
          </div>
        </div>

        {/* Row 5: Signal Leaderboard */}
        <div className="rounded-2xl border border-border bg-neutral p-6 mb-6">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-muted mb-3">Signal Leaderboard</p>
          <p className="text-[9px] text-muted mb-2">Real-time momentum signals</p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border">
                  <th className="text-left text-[8px] font-semibold uppercase tracking-wider text-text-disabled">Symbol</th>
                  <th className="text-right text-[8px] font-semibold text-text-disabled">LTP</th>
                  <th className="text-right text-[8px] font-semibold text-text-disabled">Change</th>
                  <th className="text-right text-[8px] font-semibold text-text-disabled">% Chg</th>
                </tr>
              </thead>
              <tbody>
                {topGainers.slice(0, 6).map((m, i) => (
                  <tr key={m.symbol} className="border-b border-border">
                    <td className="font-medium text-text-disabled">{m.symbol}</td>
                    <td className="text-right font-bold text-text-disabled">{fmt(m.ltp, 0)}</td>
                    <td className="text-right">
                      <span className={`${m.points >= 0 ? "text-profit" : "text-loss"} text-[8px]`}>
                        {m.points >= 0 ? "+" : ""}{m.points.toFixed(1)}
                      </span>
                    </td>
                    <td className="text-right">
                      <span className={`${m.percentage >= 0 ? "text-profit" : "text-loss"} text-[8px]`}>
                        {m.percentage >= 0 ? "+" : ""}{m.percentage.toFixed(1)}%
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Row 6: Bottom Ticker */}
        <div className="border-t border-border bg-neutral py-3">
          <Ticker stocks={liveData} />
        </div>

      </main>
    </div>
  );
}