"use client";
import { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { usePoll } from "@/lib/useLive";
import type { LiveMarketData, MarketStatus, NepseIndex, NepseSubIndex } from "@/lib/types";
import { npr, compact, pct, changeClass } from "@/lib/format";
import { Logo } from "@/components/Logo";

type Mover = { symbol: string; ltp: number; points: number; percentage: number };
type Summary = {
  nepseIndex: number; change: number; changePct: number;
  upCount: number; downCount: number; flatCount: number;
  totalValue: number; totalVolume: number; totalTransactions: number;
  sentiment: string; recommendation: string; confidence: number; points: string[];
};

/* ─── ACTION NEPSE Modern Home Dashboard - Matches Reference UI ── */
export default function ModernDashboard() {
  const [movers, setMovers] = useState<{ gainers: Mover[]; losers: Mover[] } | null>(null);
  const [news, setNews] = useState<Array<{ id: string; title: string; image: string; category: string; time: string }>>([]);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const status = usePoll<MarketStatus>("/api/market-status", 30_000);
  const indices = usePoll<{ index: NepseIndex[]; subIndices: NepseSubIndex[] }>("/api/indices", 30_000);
  const live = usePoll<{ data: LiveMarketData[]; count: number }>("/api/live", 30_000);
  const summary = usePoll<Summary>("/api/nepse-summary", 60_000);

  const nepse = indices.data?.index?.find((i) => i.index === "NEPSE Index");
  const sensitive = indices.data?.subIndices?.find((i) => i.index?.includes("Sensitive"));
  const floatIdx = indices.data?.subIndices?.find((i) => i.index?.includes("Float"));
  const open = status.data?.isOpen?.toUpperCase() === "OPEN";
  const liveData = live.data?.data ?? [];
  const s = summary.data;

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
          setMovers({ gainers: d.gainers.slice(0, 5), losers: d.losers.slice(0, 5) });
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

  const NAV = [
    { href: "/", label: "Home", icon: "🏠", active: true },
    { href: "/market", label: "Live Market", icon: "📈" },
    { href: "/chart", label: "Chart", icon: "📊" },
    { href: "/stock-analysis", label: "Stock Analysis", icon: "🔍" },
    { href: "/broker-analysis", label: "Broker Analysis", icon: "🏢" },
    { href: "/floorsheet", label: "Floorsheet", icon: "📋" },
    { href: "/portfolio", label: "Portfolio", icon: "💼" },
    { href: "/watchlist", label: "Watchlist", icon: "⭐" },
    { href: "/signals", label: "Signals", icon: "📡" },
    { href: "/news", label: "News", icon: "📰" },
    { href: "/alerts", label: "Alerts", icon: "🔔" },
    { href: "/settings", label: "Settings", icon: "⚙️" },
    { href: "/more", label: "More", icon: "⋮" },
  ];

  return (
    <div className="min-h-screen bg-[#0b0f19] text-[#d1d4dc]">
      {/* ── Mobile Sidebar Overlay ── */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-[50] bg-background/60 backdrop-blur-sm" onClick={() => setSidebarOpen(false)} />
      )}

      {/* ── Top Header ── */}
      <header className="border-b border-[#1a2536] bg-[#0f172a]/80 backdrop-blur sticky top-0 z-40">
        <div className="mx-auto max-w-[1400px] px-4 sm:px-6 py-2.5">
          <div className="flex items-center justify-between gap-3">
            {/* Left: Logo */}
            <div className="flex items-center gap-2">
              <button
                onClick={() => setSidebarOpen(!sidebarOpen)}
                className="hidden md:hidden p-2 rounded-lg border border-[#222a3a] bg-[#0f172a] text-[#64748b] hover:text-text-inverse hover:border-[#00ff87]"
              >
                ☰
              </button>
              <Link href="/" className="flex items-center gap-1">
                <div className="w-8 h-8 rounded bg-[#0f172a] border border-[#00ff87]/30 flex items-center justify-center">
                  <span className="text-xl font-black text-[#00ff87]">▲</span>
                </div>
                <div>
                  <span className="text-lg font-black text-text-inverse tracking-tight">ARTHAVED NEPSE</span>
                  <span className="text-[10px] text-[#64748b] uppercase tracking-wider">Smart Analytics · Better Decisions</span>
                </div>
              </Link>
            </div>

            {/* Center: Search */}
            <div className="flex-1 max-w-md">
              <div className="relative">
                <input
                  type="text"
                  placeholder="Search stock… (e.g. NABIL, NICA, etc.)"
                  className="w-full px-4 py-2.5 rounded-xl border border-[#222a3a] bg-[#0f172a] text-sm text-text-inverse outline-none focus:border-[#00ff87] placeholder-[#64748b]"
                />
                <button className="absolute right-3 top-2.5 text-[#64748b] hover:text-text-inverse">
                  🔍
                </button>
              </div>
            </div>

            {/* Right: Status + Actions */}
            <div className="flex items-center gap-2">
              <span className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#00ff87]/10 text-[#00ff87] text-[10px] font-semibold border border-[#00ff87]/20">
                ● Live Market
              </span>
              <span className="text-[10px] text-[#64748b] hidden sm:block">Mon, Dec 8, 2025 11:20:45</span>
              <button className="relative p-2 rounded-lg border border-[#222a3a] bg-[#0f172a] text-[#64748b] hover:text-text-inverse hover:border-[#00ff87]">
                🔔
                <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-[#ef4444] border-2 border-[#0f172a]" />
              </button>
              <button className="relative p-2 rounded-lg border border-[#222a3a] bg-[#0f172a] text-[#64748b] hover:text-text-inverse hover:border-[#00ff87]">
                <img src="https://api.dicebear.com/7.x/avataaars/svg?seed=Felix" alt="profile" className="w-7 h-7 rounded-full border border-[#222a3a]" />
              </button>
            </div>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-[1400px] px-4 sm:px-6 py-4">
        {/* ── Left Sidebar ── */}
        <aside className="hidden md:block w-64 flex-none shrink-0">
          <nav className="space-y-0.5">
            {NAV.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-3 px-3 py-2 rounded-lg transition ${
                  item.active
                    ? "bg-[#00ff87]/10 text-[#00ff87] border border-[#00ff87]/30"
                    : "text-[#64748b] hover:text-text-inverse hover:bg-[#161e2b]"
                }`}
              >
                <span className="w-6 text-center">{item.icon}</span>
                <span className="text-xs font-semibold">{item.label}</span>
              </Link>
            ))}
          </nav>
        </aside>

        {/* ── Main Content ── */}
        <main className="flex-1 min-w-0">
          {/* Row 1: Index Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
            <StatCard
              title="NEPSE Index"
              value={nepse ? npr(nepse.currentValue, 2) : "—"}
              change={nepse?.change ?? 0}
              changePct={nepse?.perChange ?? 0}
              icon="📈"
              color="text-[#00ff87]"
            />
            <StatCard
              title="Sensitive Index"
              value={sensitive ? npr(sensitive.currentValue, 2) : "—"}
              change={sensitive?.change ?? 0}
              changePct={sensitive?.perChange ?? 0}
              icon="📊"
              color="text-[#00ff87]"
            />
            <StatCard
              title="Float Index"
              value={floatIdx ? npr(floatIdx.currentValue, 2) : "—"}
              change={floatIdx?.change ?? 0}
              changePct={floatIdx?.perChange ?? 0}
              icon="💧"
              color="text-[#8b5cf6]"
            />
            <StatCard
              title="Total Turnover"
              value={`रु ${compact(totalVal / 1e7)}`}
              change={open ? adv : 0}
              changePct={open ? ((adv / Math.max(liveData.length, 1)) * 100) : 0}
              icon="💰"
              color="text-[#f59e0b]"
            />
          </div>

          {/* Row 2: Main Chart + Market Overview */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-4">
            {/* Live Chart */}
            <div className="lg:col-span-2 rounded-xl border border-[#222a3a] bg-[#0f172a] p-3 shadow-lg">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <div className="flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-[#00ff87]" />
                    <span className="text-xs font-bold text-text-inverse">Live Chart</span>
                  </div>
                  <span className="text-[10px] text-[#64748b]">NEPSE Index</span>
                </div>
                <div className="flex gap-1">
                  <button className="px-2 py-1 rounded border border-[#222a3a] bg-[#161e2b] text-[10px] text-text-inverse font-semibold">Indicators</button>
                  <button className="px-2 py-1 rounded border border-[#222a3a] bg-[#161e2b] text-[10px] text-text-inverse font-semibold">Timeframe ▾</button>
                </div>
              </div>
              <div className="h-64 flex items-end justify-between gap-1 px-2 py-4 border-t border-[#222a3a]">
                {[2680, 2695, 2710, 2690, 2705, 2720, 2735, 2728, 2740, 2732, 2736, 2730].map((v, i) => (
                  <div key={i} className="flex flex-col items-center gap-1 w-full">
                    <div className={`w-full bg-[#00ff87]/40 rounded-t ${v > 2720 ? "bg-[#00ff87]/80" : ""}`} style={{ height: `${((v - 2680) / 60) * 100}%` }} />
                    <span className="text-[9px] text-[#64748b]">{i % 2 === 0 ? `${i}:00` : ""}</span>
                  </div>
                ))}
              </div>
              <div className="flex items-center justify-between mt-2 px-2 text-[10px] text-[#64748b]">
                <span>O 2,688.20</span>
                <span>H 2,740.50</span>
                <span>L 2,685.10</span>
                <span className="text-[#00ff87] font-bold">C 2,733.62</span>
                <span>Vol: 12.75 Ar</span>
              </div>
            </div>

            {/* Market Overview */}
            <div className="rounded-xl border border-[#222a3a] bg-[#0f172a] p-3 shadow-lg">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-xs font-bold text-text-inverse uppercase tracking-wider">Market Overview</h3>
                <Link href="/market" className="text-[10px] text-[#00ff87] hover:underline">View All →</Link>
              </div>
              <div className="relative">
                <div className="w-32 h-32 mx-auto">
                  <svg className="w-full h-full" viewBox="0 0 42 42">
                    <circle cx="21" cy="21" r="16" stroke="#1e293b" strokeWidth="3" fill="none" />
                    <circle cx="21" cy="21" r="16" stroke="#00ff87" strokeWidth="3" fill="none" strokeDasharray="66 100" className="transition-all" />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center">
                    <span className="text-xl font-bold text-text-inverse">68%</span>
                    <span className="text-[10px] text-[#64748b]">Bullish</span>
                  </div>
                </div>
                <div className="mt-3 space-y-1 text-[10px]">
                  <div className="flex justify-between">
                    <span className="flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#00ff87]" />
                      <span className="text-[#00ff87] font-semibold">Advance 198 (41.24%)</span>
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#ef4444]" />
                      <span className="text-[#ef4444] font-semibold">Decline 87 (36.08%)</span>
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#64748b]" />
                      <span className="text-[#64748b] font-semibold">Unchanged 15 (6.20%)</span>
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </main>

        {/* ── Row 3: Top Gainers / Top Losers ── */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-4">
          <MoversPanel title="Top Gainers" color="text-[#00ff87]" movers={topGainers} />
          <MoversPanel title="Top Losers" color="text-[#ef4444]" movers={topLosers} />
        </div>

        {/* ── Row 4: Broker Analysis ── */}
        <div className="rounded-xl border border-[#222a3a] bg-[#0f172a] p-3 shadow-lg mb-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-xs font-bold text-text-inverse uppercase tracking-wider">Broker Analysis</h3>
            <Link href="/broker-analysis" className="text-[10px] text-[#00ff87] hover:underline">View All →</Link>
          </div>
          <div className="grid grid-cols-3 gap-3">
            {[
              { name: "NABIL", turnover: "रु 3.25 Ar" },
              { name: "HBL", turnover: "रु 2.87 Ar" },
              { name: "NIMB", turnover: "रु 2.41 Ar" },
            ].map((b, i) => (
              <div key={i} className="flex items-center justify-between px-2 py-2 rounded-lg border border-[#222a3a] bg-[#161e2b]">
                <div className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded bg-[#161e2b] flex items-center justify-center text-[9px] font-bold text-text-inverse">
                    #{i + 1}
                  </span>
                  <span className="text-xs font-semibold text-text-inverse">{b.name}</span>
                </div>
                <div className="flex items-end gap-1">
                  <span className="text-xs font-mono text-[#00ff87]">{b.turnover}</span>
                  <div className="w-16 h-1 bg-[#222a3a] rounded-full overflow-hidden">
                    <div className="h-full bg-[#00ff87]" style={{ width: `${100 - i * 25}%` }} />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* ── Row 5: Market News ── */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-4">
          <NewsCard news={news} />
          <div className="rounded-xl border border-[#222a3a] bg-[#0f172a] p-3 shadow-lg">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-xs font-bold text-text-inverse uppercase tracking-wider">Market Status</h3>
            </div>
            <div className="flex items-center gap-3 p-3 rounded-lg border border-[#222a3a] bg-[#161e2b]">
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: open ? "#00ff87" : "#ef4444" }} />
              <span className={`text-xs font-bold ${open ? "text-[#00ff87]" : "text-[#ef4444]"}`}>
                {open ? "Market Open" : "Market Closed"}
              </span>
              <span className="ml-auto text-[10px] text-[#64748b] font-mono">11:20:45 NPT</span>
            </div>
            <div className="grid grid-cols-3 gap-2 mt-3">
              <MiniStat label="Advances" value={adv} color="text-[#00ff87]" />
              <MiniStat label="Declines" value={dec} color="text-[#ef4444]" />
              <MiniStat label="Unchanged" value={unc} color="text-[#64748b]" />
            </div>
          </div>
        </div>

        {/* ── Quick Actions ── */}
        <div className="rounded-xl border border-[#222a3a] bg-[#0f172a] p-4 shadow-lg">
          <h3 className="text-xs font-bold text-text-inverse uppercase tracking-wider mb-3">Quick Actions</h3>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <QuickAction icon="🔍" label="Search Stocks" href="/market" />
            <QuickAction icon="⚖️" label="Compare" href="/compare" />
            <QuickAction icon="🔔" label="Set Alert" href="/alerts" />
            <QuickAction icon="💼" label="My Portfolio" href="/portfolio" />
          </div>
        </div>
      </div>
    </div>
  );
}

/* ─── Components ─── */

function StatCard({ title, value, change, changePct, icon, color }: { title: string; value: string; change: number; changePct: number; icon: string; color: string }) {
  return (
    <div className="rounded-xl border border-[#222a3a] bg-[#0f172a] p-3 shadow-lg">
      <div className="flex items-center justify-between mb-2">
        <span className="text-[10px] font-bold {color} uppercase tracking-wider">{icon} {title}</span>
        <span className={`text-[10px] font-bold ${changePct >= 0 ? "text-[#00ff87]" : "text-[#ef4444]"}`}>
          {changePct >= 0 ? "+" : ""}{changePct.toFixed(2)}%
        </span>
      </div>
      <div className="text-2xl font-black text-text-inverse tabular-nums">{value}</div>
      <div className={`text-xs font-bold mt-1 ${changePct >= 0 ? "text-[#00ff87]" : "text-[#ef4444]"}`}>
        {changePct >= 0 ? "▲" : "▼"} {Math.abs(change).toFixed(2)} ({changePct >= 0 ? "+" : ""}{changePct.toFixed(2)}%)
      </div>
    </div>
  );
}

function MoversPanel({ title, color, movers }: { title: string; color: string; movers: Mover[] }) {
  return (
    <div className="rounded-xl border border-[#222a3a] bg-[#0f172a] p-3 shadow-lg">
      <h3 className="text-xs font-bold text-text-inverse mb-3 flex items-center gap-1">
        <span className={color}>{title === "Top Gainers" ? "▲" : "▼"}</span> {title}
      </h3>
      <div className="space-y-1.5">
        {movers.length > 0 ? movers.map((m, i) => (
          <div key={i} className="flex items-center justify-between gap-2 px-2 py-1.5 rounded border border-transparent hover:border-[#00ff87]/30 hover:bg-[#161e2b]/50 transition">
            <div className="flex items-center gap-1">
              <span className="w-5 h-5 rounded bg-[#161e2b] flex items-center justify-center text-[9px] font-bold text-text-inverse">
                #{i + 1}
              </span>
              <span className="text-xs font-semibold text-text-inverse">{m.symbol}</span>
            </div>
            <div className="text-right">
              <span className="text-xs font-mono text-[#d1d4dc]">{npr(m.ltp)}</span>
              <span className={`text-[9px] font-bold ${m.points >= 0 ? "text-[#00ff87]" : "text-[#ef4444]"}`}>
                {m.points >= 0 ? "+" : ""}{m.points.toFixed(2)} ({m.percentage >= 0 ? "+" : ""}{m.percentage.toFixed(2)}%)
              </span>
            </div>
          </div>
        )) : (
          <div className="text-center py-4 text-[#64748b] text-xs">No data available</div>
        )}
      </div>
    </div>
  );
}

function NewsCard({ news }: { news: Array<{ id: string; title: string; image: string; category: string; time: string }> }) {
  return (
    <div className="rounded-xl border border-[#222a3a] bg-[#0f172a] p-3 shadow-lg">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-xs font-bold text-text-inverse uppercase tracking-wider">Market News</h3>
        <Link href="/news" className="text-[10px] text-[#00ff87] hover:underline">View All →</Link>
      </div>
      <div className="space-y-3">
        {news.length > 0 ? news.map((n, i) => (
          <div key={i} className="flex gap-2">
            <div className="w-16 h-10 rounded-lg border border-[#222a3a] bg-[#161e2b] flex-shrink-0 flex items-center justify-center text-[9px] font-bold text-[#00ff87]">
              {i + 1}
            </div>
            <div className="flex-1">
              <span className="block text-[9px] font-bold text-[#00ff87]">{n.category}</span>
              <span className="block text-xs text-[#d1d4dc] line-clamp-1">{n.title}</span>
              <span className="block text-[9px] text-[#64748b] mt-0.5">{new Date(n.time).toLocaleDateString()}</span>
            </div>
          </div>
        )) : (
          <div className="text-center py-4 text-[#64748b] text-xs">No news available</div>
        )}
      </div>
    </div>
  );
}

function MiniStat({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div className="text-center">
      <div className={`text-xs font-bold ${color}`}>{value}</div>
      <div className="text-[9px] text-[#64748b]">{label}</div>
    </div>
  );
}

function QuickAction({ icon, label, href }: { icon: string; label: string; href: string }) {
  return (
    <Link href={href} className="flex flex-col items-center gap-1 p-2 rounded-lg border border-[#222a3a] bg-[#161e2b] text-center hover:border-[#00ff87] transition">
      <span className="text-lg">{icon}</span>
      <span className="text-[9px] font-semibold text-text-inverse">{label}</span>
    </Link>
  );
}