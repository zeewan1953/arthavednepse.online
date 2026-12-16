"use client";
import { Suspense, useState, useEffect, useMemo } from "react";
import Link from "next/link";
import AccumulationPanel from "@/components/accumulation/AccumulationPanel";
import { useSearchParams } from "next/navigation";
import { usePoll } from "@/lib/useLive";
import type { LiveMarketData } from "@/lib/types";

// ─── Types ───────────────────────────────────────────────────────────────────
type Mover = {
  symbol: string; ltp: number;
  points?: number; pointChange?: number;
  percentage?: number; percentageChange?: number;
  category?: string;
};
const mPt = (m: Mover) => m.points ?? m.pointChange ?? 0;
const mPct = (m: Mover) => m.percentage ?? m.percentageChange ?? 0;
type MoversResp = { gainers: Mover[]; losers: Mover[]; volume: Mover[]; turnover: Mover[] };
type Macd = { macd: number; signal: number; histogram: number };
type Pivot = { p: number; s1: number; s2: number; r1: number; r2: number };
type Summary = {
  nepseIndex: number; change: number; changePct: number;
  previousClose: number; dayHigh: number; dayLow: number;
  week52High: number; week52Low: number;
  upCount: number; downCount: number; flatCount: number;
  totalValue: number; totalVolume: number; totalTransactions: number;
  sentiment: string; recommendation: string; confidence: number; points: string[];
  rsi: number | null;
  macd: Macd | null;
  pivot: Pivot | null;
  trend: string;
  marketStatus: string;
  sparkline: number[];
  fearGreed: number | null;
  fearGreedLabel: string;
  rsiStatus: string | null;
  macdSignal: "Bullish" | "Bearish" | null;
  macdStrength: string | null;
  breadthStrength: string | null;
  momentum: string | null;
  momentumDirection: "Bullish" | "Bearish" | "Mixed" | null;
  syncOk: boolean;
  syncedAt: number | null;
  source: string;
  generatedAt: number;
};

// ─── Format helpers ──────────────────────────────────────────────────────────
type Num = number | null | undefined;
const fmt = (n: Num, dp = 2) =>
  n === null || n === undefined || Number.isNaN(n)
    ? "—"
    : n.toLocaleString("en-IN", { minimumFractionDigits: dp, maximumFractionDigits: dp });
const cr = (n: Num) => (n === null || n === undefined ? "—" : `Rs. ${(n / 1e7).toFixed(2)} Cr`);
const int = (n: Num) => (n === null || n === undefined ? "—" : Math.round(n).toLocaleString("en-IN"));
const chgCls = (n: Num) => (n === null || n === undefined || n === 0 ? "text-muted" : n > 0 ? "text-up" : "text-down");

// ─── Tiny inline charts (SVG, no library) ───────────────────────────────────
function SegDonut({
  parts, size = 76, stroke = 9, center,
}: { parts: Array<{ v: number; color: string }>; size?: number; stroke?: number; center?: React.ReactNode }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const total = parts.reduce((a, p) => a + Math.max(0, p.v), 0) || 1;
  let offset = 0;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-2)" strokeWidth={stroke} />
        {parts.map((p, i) => {
          if (p.v <= 0) return null;
          const len = (p.v / total) * c;
          const el = (
            <circle
              key={i}
              cx={size / 2}
              cy={size / 2}
              r={r}
              fill="none"
              stroke={p.color}
              strokeWidth={stroke}
              strokeDasharray={`${len} ${c - len}`}
              strokeDashoffset={-offset}
              transform={`rotate(-90 ${size / 2} ${size / 2})`}
            />
          );
          offset += len;
          return el;
        })}
      </svg>
      {center && <div className="absolute inset-0 grid place-items-center text-center leading-none">{center}</div>}
    </div>
  );
}

function Sparkline({ values, className = "h-10 w-full", color }: { values: number[]; className?: string; color?: string }) {
  if (values.length < 2) return null;
  const w = 240;
  const h = 40;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pts = values
    .map((v, i) => `${(i / (values.length - 1)) * w},${h - 2 - ((v - min) / span) * (h - 4)}`)
    .join(" ");
  const up = values[values.length - 1] >= values[0];
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className={className}>
      <polyline
        points={pts}
        fill="none"
        stroke={color ?? (up ? "var(--up)" : "var(--down)")}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

function RsiBar({ value }: { value: number }) {
  const pos = Math.max(0, Math.min(100, value));
  return (
    <div className="relative h-1.5 rounded-full" style={{ background: "linear-gradient(90deg, #86EFAC 0%, #86EFAC 30%, #E2E8F0 30%, #E2E8F0 70%, #FCA5A5 70%, #FCA5A5 100%)" }}>
      <span className="absolute -top-1 h-3.5 w-1 rounded-full bg-foreground" style={{ left: `${pos}%` }} />
    </div>
  );
}

function FearGreedGauge({ value, label }: { value: number | null; label: string }) {
  const v = value ?? 50;
  const angle = -90 + (Math.max(0, Math.min(100, v)) / 100) * 180;
  // One soft tone per band, shared with the legend chips and breadth bars,
  // so the whole panel uses the same light palette everywhere.
  const color = value === null ? "#E2E8F0" : v <= 24 ? "#F87171" : v <= 44 ? "#FCA5A5" : v <= 55 ? "#CBD5E1" : v <= 74 ? "#86EFAC" : "#22C55E";
  return (
    <div className="flex items-center gap-3">
      <svg viewBox="0 0 100 58" className="h-14 w-24 shrink-0" aria-hidden="true">
        <path d="M10 52 A42 42 0 0 1 90 52" fill="none" stroke="#EDF0F3" strokeWidth="10" strokeLinecap="round" />
        <path d="M10 52 A42 42 0 0 1 90 52" fill="none" stroke={color} strokeWidth="10" strokeLinecap="round" strokeDasharray={`${(v / 100) * 132} 132`} />
        <line x1="50" y1="52" x2={50 + 34 * Math.cos((angle * Math.PI) / 180)} y2={52 + 34 * Math.sin((angle * Math.PI) / 180)} stroke="#172033" strokeWidth="2.5" strokeLinecap="round" />
        <circle cx="50" cy="52" r="4" fill="#172033" />
      </svg>
      <div className="min-w-0">
        <div className="font-bold tabular-nums" style={{ color }}>{value === null ? "—" : value}</div>
        <div className="truncate text-[10px] font-semibold text-foreground">{label}</div>
        <div className="text-[9px] text-muted">Fear &amp; Greed · 0–100</div>
      </div>
    </div>
  );
}

// --- Momentum & Fear-Greed helpers (measured values only) ---
// One light palette for the whole panel: light green = positive,
// light red = negative, light grey = neutral. Same hex everywhere.
const lightChip = (dir: "Bullish" | "Bearish" | "Mixed" | null | undefined) =>
  dir === "Bullish" ? "bg-[#DCFCE7] text-[#22C55E]" : dir === "Bearish" ? "bg-[#FEE2E2] text-[#F87171]" : "bg-[#F1F5F9] text-[#64748B]";

// ─── Panel shell — every box uses this ───────────────────────────────────────
function Panel({
  children, className = "", padded = false,
}: { children: React.ReactNode; className?: string; padded?: boolean }) {
  return (
    <div
      className={`rounded-xl border border-border bg-surface shadow-sm transition-shadow duration-200 hover:shadow-md ${
        padded ? "p-4" : ""
      } ${className}`}
    >
      {children}
    </div>
  );
}

// ─── Panel header ────────────────────────────────────────────────────────────
function PanelHead({ icon, title, hint }: { icon: string; title: string; hint?: string }) {
  return (
    <div className="flex items-center justify-between gap-2 border-b border-border/70 px-3 py-2">
      <h3 className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-foreground">
        <span className="text-sm leading-none">{icon}</span>
        {title}
      </h3>
      {hint && <span className="text-[9px] text-muted">{hint}</span>}
    </div>
  );
}

// ─── KPI card (blue / green / gold tones) ───────────────────────────────────
const TONES = {
  blue: { border: "border-primary/25", chip: "bg-primary/10 text-primary", bar: "bg-primary" },
  green: { border: "border-accent/25", chip: "bg-accent/10 text-accent", bar: "bg-accent" },
  gold: { border: "border-gold/30", chip: "bg-gold/10 text-gold", bar: "bg-gold" },
};

function KpiCard({
  label, value, sub, icon, tone,
}: { label: string; value: string; sub: string; icon: string; tone: keyof typeof TONES }) {
  const t = TONES[tone];
  return (
    <div className={`relative overflow-hidden rounded-xl border bg-surface p-3 shadow-sm transition duration-200 hover:-translate-y-0.5 hover:shadow-md ${t.border}`}>
      <span className={`absolute inset-x-0 top-0 h-0.5 ${t.bar}`} />
      <div className="flex items-start justify-between gap-2">
        <span className="text-[9px] font-semibold uppercase tracking-wider text-muted">{label}</span>
        <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-md text-[11px] ${t.chip}`}>{icon}</span>
      </div>
      <div className="mt-1.5 truncate text-lg font-extrabold tabular-nums text-foreground">{value}</div>
      <div className="text-[9px] text-muted">{sub}</div>
    </div>
  );
}

// ─── Mini candle chart for the third KPI box (real UDF bars only) ───────────
function MiniCandles({ symbol }: { symbol: string }) {
  const [bars, setBars] = useState<Array<{ o: number; h: number; l: number; c: number }> | null>(null);
  useEffect(() => {
    let alive = true;
    fetch(`/api/chart/udf/history?symbol=${encodeURIComponent(symbol)}&resolution=1D&countback=90`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!alive) return;
        if (j?.s === "ok" && Array.isArray(j.c) && Array.isArray(j.o)) {
          setBars(j.c.map((c: number, i: number) => ({ o: j.o[i], h: j.h[i], l: j.l[i], c })));
        } else setBars([]);
      })
      .catch(() => { if (alive) setBars([]); });
    return () => { alive = false; };
  }, [symbol]);

  if (!bars?.length) {
    return (
      <div className="flex flex-1 items-center justify-center text-lg font-extrabold tabular-nums text-muted">—</div>
    );
  }
  const shown = bars.slice(-48);
  const min = Math.min(...shown.map((b) => b.l));
  const max = Math.max(...shown.map((b) => b.h));
  const span = max - min || 1;
  const W = 260;
  const H = 52;
  const step = W / shown.length;
  const y = (v: number) => H - 2 - ((v - min) / span) * (H - 4);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="mt-1 w-full flex-1" aria-hidden="true">
      {shown.map((b, i) => {
        const up = b.c >= b.o;
        const color = up ? "var(--up)" : "var(--down)";
        const x = i * step + step / 2;
        const top = y(Math.max(b.o, b.c));
        const bot = y(Math.min(b.o, b.c));
        return (
          <g key={i} stroke={color} fill={color}>
            <line x1={x} x2={x} y1={y(b.h)} y2={y(b.l)} strokeWidth={1} vectorEffect="non-scaling-stroke" />
            <rect x={x - Math.max(1, step * 0.32)} y={top} width={Math.max(1.5, step * 0.64)} height={Math.max(1, bot - top)} stroke="none" />
          </g>
        );
      })}
    </svg>
  );
}

// ─── Top movers tabbed panel ─────────────────────────────────────────────────
function MoversPanel({ movers }: { movers: MoversResp | null }) {
  const [tab, setTab] = useState<"gainers" | "losers" | "volume">("gainers");
  const rows = movers ? movers[tab] ?? [] : [];
  const tabs: Array<{ key: typeof tab; label: string }> = [
    { key: "gainers", label: "Gainers" },
    { key: "losers", label: "Losers" },
    { key: "volume", label: "Volume" },
  ];

  return (
    <Panel>
      <div className="flex items-center justify-between gap-2 border-b border-border/70 px-3 py-2">
        <h3 className="text-[11px] font-bold uppercase tracking-wider text-foreground">Market Movers</h3>
        <div className="flex gap-1 rounded-lg bg-surface-2 p-0.5">
          {tabs.map((t) => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide transition ${
                tab === t.key ? "bg-surface text-primary shadow-sm" : "text-muted hover:text-foreground"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-[1fr_auto_auto_auto] gap-x-2 px-3 py-1 text-[9px] font-semibold uppercase tracking-wider text-muted">
        <span>Symbol</span>
        <span className="text-right">LTP</span>
        <span className="text-right">Change</span>
        <span className="text-right">% Chg</span>
      </div>

      <div className="max-h-[224px] overflow-y-auto">
        {rows.length === 0 ? (
          <div className="px-3 py-6 text-center text-xs text-muted">No data available</div>
        ) : (
          rows.slice(0, 12).map((s) => (
            <Link
              href={`/stock/${s.symbol}`}
              key={s.symbol}
              className="grid grid-cols-[1fr_auto_auto_auto] items-center gap-x-2 border-b border-border/40 px-3 py-1.5 transition last:border-0 hover:bg-surface-2"
            >
              <div className="min-w-0">
                <span className="truncate text-xs font-bold text-foreground">{s.symbol}</span>
                {s.category && <span className="ml-1.5 hidden truncate text-[9px] text-muted sm:inline">{s.category}</span>}
              </div>
              <span className="text-right text-xs font-semibold tabular-nums text-foreground">{fmt(s.ltp, 2)}</span>
              <span className={`text-right text-xs tabular-nums ${chgCls(mPt(s))}`}>
                {mPt(s) > 0 ? "+" : ""}{fmt(mPt(s), 2)}
              </span>
              <span className={`w-14 rounded px-1 py-0.5 text-right text-[11px] font-bold tabular-nums ${mPct(s) >= 0 ? "bg-[#DCFCE7] text-[#22C55E]" : "bg-[#FEE2E2] text-[#F87171]"}`}>
                {mPct(s) > 0 ? "+" : ""}{fmt(mPct(s), 2)}%
              </span>
            </Link>
          ))
        )}
      </div>
    </Panel>
  );
}

type IndexRow = { index: string; currentValue?: number; close?: number; change?: number; perChange?: number };

// ─── Combined Accumulation / Distribution panel ─────────────────────────────
// One box, two sides. LEFT = Distribution (red): heavy turnover, price down.
// RIGHT = Accumulation (green): heavy turnover, price up a little.
// Each row shows WHY it matched: turnover multiple + % change. Thresholds are
// stated on the panel so the rule is clear. No buy/sell call is made.
// No fixed/default stock anywhere. The AI analysis link opens the
// analysis page empty; the user searches and picks a symbol there.

// ─── Main Dashboard ──────────────────────────────────────────────────────────
function DashboardInner() {
  const params = useSearchParams();
  const urlSymbol = (params.get("symbol") ?? "").trim().toUpperCase();
  const [movers, setMovers] = useState<MoversResp | null>(null);
  const [prob, setProb] = useState<{ regime: string; counts: { high: number; moderate: number; early: number }; nextSessionDate: string | null } | null>(null);

  const live = usePoll<{ data: LiveMarketData[]; count: number }>("/api/live", 30_000);
  // Keep the last good summary in browser storage. A short network or
  // server gap must never blank RSI/MACD/Fear & Greed to N/A.
  const summary = usePoll<Summary>("/api/nepse-summary", 60_000);
  const [savedSummary, setSavedSummary] = useState<Summary | null>(null);
  useEffect(() => {
    try {
      const raw = localStorage.getItem("axion-summary-v1");
      if (raw) { const p = JSON.parse(raw) as Summary; if (p && p.rsi != null && p.macd) setSavedSummary(p); }
    } catch { /* ignore */ }
  }, []);
  useEffect(() => {
    if (summary.data && summary.data.rsi != null && summary.data.macd) {
      setSavedSummary(summary.data);
      try { localStorage.setItem("axion-summary-v1", JSON.stringify(summary.data)); } catch { /* ignore */ }
    }
  }, [summary.data]);
  const indices = usePoll<{ index: IndexRow[]; subIndices: IndexRow[] }>("/api/indices", 60_000);
  const archive = usePoll<{ indexDays: number; stockDays: number; lastIndexDate: string | null }>("/api/archive/status", 300_000);

  useEffect(() => {
    const load = () => fetch("/api/movers").then((r) => (r.ok ? r.json() : null)).then(setMovers).catch(() => {});
    load();
    const id = setInterval(load, 60_000);
    return () => clearInterval(id);
  }, []);

  // Probability Watchlist summary (one light fetch; the scan itself is cached server-side).
  useEffect(() => {
    fetch("/api/probability/overview", { cache: "force-cache" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (j?.counts) setProb(j); })
      .catch(() => {});
  }, []);

  const s = summary.data ?? savedSummary;
  const tickerStocks = live.data?.data ?? [];
  const symbolList = useMemo(
    () => ["NEPSE", ...tickerStocks.map((t) => t.symbol).filter(Boolean).sort()],
    [tickerStocks],
  );

  // Leaderboard uses measured values only: % change, traded volume and turnover.
  const signalLeaderboard = useMemo(() => {
    const rows = tickerStocks.filter((s) => {
      const symbol = s.symbol ?? "";
      return /\D/.test(symbol) && symbol.length <= 12 && !/^\d/.test(symbol) && !symbol.toUpperCase().includes("MF");
    });
    if (!rows.length) return [];
    const avgVolume = rows.reduce((sum, s) => sum + (s.totalTradeQuantity ?? 0), 0) / rows.length;
    return rows
      .map((s) => {
        const pct = s.percentageChange ?? 0;
        const volume = s.totalTradeQuantity ?? 0;
        return {
          symbol: s.symbol,
          ltp: s.lastTradedPrice ?? 0,
          changePercent: pct,
          volume,
          volRatio: avgVolume > 0 ? volume / avgVolume : 0,
          turnover: s.totalTradeValue ?? (s.lastTradedPrice ?? 0) * volume,
          flow: pct >= 2 ? "Buy" : pct <= -2 ? "Sell" : "Neutral",
        };
      })
      .sort((a, b) => b.changePercent - a.changePercent)
      .slice(0, 12);
  }, [tickerStocks]);

  const action = (s?.recommendation ?? "HOLD").split("(")[0].trim().toUpperCase();
  const actionCls =
    action.includes("SELL")
      ? "border-[#FCA5A5] bg-[#FEE2E2] text-[#F87171]"
      : action.includes("BUY")
        ? "border-[#86EFAC] bg-[#DCFCE7] text-[#22C55E]"
        : "border-[#E2E8F0] bg-[#F1F5F9] text-[#64748B]";
  const updatedAt = s?.generatedAt
    ? new Date(s.generatedAt).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" })
    : null;

  const summaryText = useMemo(() => {
    if (!s?.points?.length) return [];
    return s.points.slice(0, 4);
  }, [s]);

  // Scan the whole live list (not just the top 10) with fixed, stated rules.
  const scan = useMemo(
    () => tickerStocks.filter((s) => (s.lastTradedPrice ?? 0) > 0 && (s.totalTradeQuantity ?? 0) > 0),
    [tickerStocks],
  );
  // Prefer the live feed for breadth: it counts traded symbols only.
  const breadth = useMemo(() => {
    const live = tickerStocks;
    const up = live.length ? live.filter((x) => (x.percentageChange ?? 0) > 0).length : (s?.upCount ?? 0);
    const dn = live.length ? live.filter((x) => (x.percentageChange ?? 0) < 0).length : (s?.downCount ?? 0);
    const nc = live.length ? live.filter((x) => (x.percentageChange ?? 0) === 0).length : (s?.flatCount ?? 0);
    const total = up + dn + nc || 1;
    return { up, dn, nc, total, upPct: (up / total) * 100, dnPct: (dn / total) * 100, ncPct: (nc / total) * 100 };
  }, [s, tickerStocks]);

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-2.5">
      {/* ── Stat grid: 3 KPI boxes ── */}
      <section className="grid grid-cols-3 gap-3">
        <Link
          href="/probability"
          title="Probability Watchlist"
          aria-label="Probability Watchlist"
          className={`relative flex h-full flex-col overflow-hidden rounded-xl border bg-surface p-3 shadow-sm transition duration-200 hover:shadow-md ${
            prob?.regime === "bullish" ? "border-up/30" : prob?.regime === "bearish" ? "border-down/30" : "border-primary/25"
          }`}
        >
          <style>{`@keyframes probUp{from{transform:translateY(1px)}to{transform:translateY(-3px)}}@keyframes probDown{from{transform:translateY(-1px)}to{transform:translateY(3px)}}@keyframes probSide{0%,100%{transform:translateX(-2px)}50%{transform:translateX(2px)}}@media (prefers-reduced-motion: reduce){.prob-arrow{animation:none!important}}`}</style>
          <span className={`absolute inset-x-0 top-0 h-0.5 ${prob?.regime === "bullish" ? "bg-up" : prob?.regime === "bearish" ? "bg-down" : "bg-primary"}`} />
          <div className="flex items-start justify-between gap-2">
            <span className="truncate text-[9px] font-semibold uppercase tracking-wider text-muted">🎯 Probability Watchlist</span>
            <span
              className={`grid h-6 w-6 shrink-0 place-items-center rounded-md text-[11px] ${
                prob?.regime === "bullish" ? "bg-up-bg text-up" : prob?.regime === "bearish" ? "bg-down-bg text-down" : "bg-primary/10 text-primary"
              }`}
              aria-hidden="true"
            >
              {prob?.regime === "bullish" ? "↗" : prob?.regime === "bearish" ? "↘" : "→"}
            </span>
          </div>
          <div className="mt-1.5 flex flex-1 flex-col justify-center">
            <div
              className={`truncate text-lg font-extrabold ${
                prob?.regime === "bullish" ? "text-up" : prob?.regime === "bearish" ? "text-down" : prob?.regime === "sideways" ? "text-warning" : "text-foreground"
              }`}
            >
              {prob ? (
                <>
                  <span
                    className="prob-arrow mr-1 inline-block align-[-2px] text-[15px] leading-none"
                    style={{
                      animation:
                        prob.regime === "bullish"
                          ? "probUp 1.4s ease-in-out infinite alternate"
                          : prob.regime === "bearish"
                            ? "probDown 1.4s ease-in-out infinite alternate"
                            : prob.regime === "sideways"
                              ? "probSide 1.8s ease-in-out infinite"
                              : undefined,
                    }}
                    aria-hidden="true"
                  >
                    {prob.regime === "bullish" ? "▲" : prob.regime === "bearish" ? "▼" : prob.regime === "sideways" ? "↔" : ""}
                  </span>
                  {prob.regime.toUpperCase()}
                </>
              ) : (
                "—"
              )}
              {prob?.nextSessionDate ? <span className="ml-1 text-[10px] font-semibold text-muted">· next {prob.nextSessionDate.slice(5)}</span> : null}
            </div>
            <div className="truncate text-[9px] text-muted">
              {prob ? <>High <span className="font-bold text-up">{prob.counts.high}</span> · Moderate {prob.counts.moderate} · Early {prob.counts.early}</> : "Loading…"}
            </div>
          </div>
        </Link>
        <Link
          href="/ai-analysis"
          title="AI Stock Analysis"
          aria-label="AI Stock Analysis"
          className="relative flex h-full flex-col overflow-hidden rounded-xl border border-accent/25 bg-surface p-3 shadow-sm transition duration-200 hover:shadow-md"
        >
          <span className="absolute inset-x-0 top-0 h-0.5 bg-accent" />
          <div className="flex items-start justify-between gap-2">
            <span className="truncate text-[9px] font-semibold uppercase tracking-wider text-muted">AI Stock Analysis</span>
            <span className="grid h-6 w-6 shrink-0 place-items-center rounded-md bg-accent/10 text-[11px] text-accent" aria-hidden="true">🤖</span>
          </div>
          <div className="mt-1.5 flex flex-1 flex-col justify-center">
            <div className="truncate text-lg font-extrabold text-foreground">आजको विश्लेषण</div>
            <div className="text-[9px] text-muted">हेर्नुहोस् → · यो विश्लेषण मात्र हो, लगानी सल्लाह होइन।</div>
          </div>
        </Link>
        <Link
          href={`/chart?symbol=${encodeURIComponent(urlSymbol || "NEPSE INDEX")}`}
          title="Open full chart"
          aria-label="Open full chart"
          className="relative flex h-full flex-col overflow-hidden rounded-xl border border-gold/30 bg-surface p-3 shadow-sm transition duration-200 hover:shadow-md"
        >
          <span className="absolute inset-x-0 top-0 h-0.5 bg-gold" />
          <div className="flex items-start justify-between gap-2">
            <span className="truncate text-[9px] font-semibold uppercase tracking-wider text-muted">{urlSymbol || "NEPSE Index"} chart</span>
            <span className="grid h-6 w-6 shrink-0 place-items-center rounded-md bg-gold/10 text-[11px] text-gold" aria-hidden="true">⤢</span>
          </div>
          <MiniCandles symbol={urlSymbol || "NEPSE INDEX"} />
        </Link>
      </section>

      {/* ── Stock Data Name ── */}
      <section className="rounded-xl border border-border bg-surface p-3 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">Stock Data Name</span>
          <Link href="/data-name" className="text-xs font-semibold text-primary hover:underline">Open →</Link>
        </div>
      </section>

      {/* ── Market summary (full chart is on /chart only) ── */}
      <section className="space-y-3">
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <Panel className="lg:col-span-2">
          <PanelHead
            icon="🧠"
            title="Market Summary"
            hint={`${updatedAt ? `Updated ${updatedAt}` : "Analysis"}${archive.data?.indexDays ? ` · ${archive.data.indexDays}d saved` : ""}`}
          />

          <div className="grid grid-cols-1 gap-4 p-4 sm:grid-cols-4">
            {/* NEPSE live index + chart link */}
            <div className="min-w-0">
              <div className="flex items-baseline gap-2">
                <span className="text-lg font-extrabold tabular-nums text-foreground">{s ? fmt(s.nepseIndex, 2) : "—"}</span>
                <span className={`text-[11px] font-bold tabular-nums ${chgCls(s?.changePct)}`}>{s ? `${s.changePct > 0 ? "+" : ""}${fmt(s.changePct, 2)}%` : "—"}</span>
              </div>
              <div className="text-[9px] text-muted">NEPSE Index{s ? ` · prev ${fmt(s.previousClose, 2)}` : ""}{s?.marketStatus ? ` · ${s.marketStatus}` : ""}</div>
              <Link href="/chart" className="mt-1 inline-block text-[10px] font-bold text-primary hover:underline">Open NEPSE chart →</Link>
            </div>

            {/* Verdict + confidence ring */}
            <div className="flex items-center gap-3">
              <SegDonut
                parts={[{ v: s?.confidence ?? 0, color: "var(--gold)" }]}
                center={<span className="text-sm font-extrabold text-foreground">{s ? `${s.confidence}%` : "—"}</span>}
              />
              <div className="min-w-0">
                <span className="inline-block rounded-md border border-border bg-surface-2 px-2.5 py-0.5 text-[11px] font-bold text-foreground">{action}</span>
                <div className="mt-1 truncate text-[11px] font-semibold text-foreground">{s?.sentiment ?? "—"}</div>
                <div className="text-[9px] text-muted">भरोसा · {s?.trend ?? "—"} trend</div>
              </div>
            </div>

            {/* Breadth donut */}
            <div className="flex items-center gap-3">
              <SegDonut
                parts={[
                  { v: breadth.up, color: "var(--up)" },
                  { v: breadth.dn, color: "var(--down)" },
                  { v: breadth.nc, color: "var(--muted-light)" },
                ]}
                center={<span className="text-[11px] font-bold tabular-nums text-foreground">{breadth.up}/{breadth.dn}</span>}
              />
              <div className="min-w-0 space-y-0.5 text-[10px]">
                <div className="font-semibold text-foreground">Market breadth</div>
                <div className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-up" /> {breadth.up} advancing</div>
                <div className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-down" /> {breadth.dn} declining</div>
                <div className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-muted-light" /> {breadth.nc} unchanged</div>
              </div>
            </div>

            {/* Measured signals only */}
            <div className="space-y-2.5">
              <div>
                <div className="flex items-center justify-between text-[9px] text-muted">
                  <span>RSI (14)</span>
                  <span className="font-bold tabular-nums text-foreground">{s?.rsi != null ? s.rsi : "—"}</span>
                </div>
                {s?.rsi != null ? (
                  <div className="mt-1"><RsiBar value={s.rsi} /></div>
                ) : (
                  <div className="mt-1 text-[9px] text-muted-light">History not available</div>
                )}
              </div>
              <div className="flex items-center justify-between text-[9px]">
                <span className="text-muted">MACD</span>
                {s?.macd ? (
                  <span className={`rounded px-1.5 py-0.5 font-bold tabular-nums ${s.macd.histogram >= 0 ? "bg-[#DCFCE7] text-[#22C55E]" : "bg-[#FEE2E2] text-[#F87171]"}`}>
                    {s.macd.histogram >= 0 ? "Bullish" : "Bearish"} {s.macd.histogram >= 0 ? "+" : ""}{s.macd.histogram}
                  </span>
                ) : (
                  <span className="font-bold rounded bg-[#F1F5F9] px-1.5 py-0.5 text-[#64748B]">—</span>
                )}
              </div>
              <div className="flex items-center justify-between text-[9px]">
                <span className="text-muted">Day range</span>
                <span className="font-semibold tabular-nums text-foreground">{s ? `${fmt(s.dayLow, 1)} – ${fmt(s.dayHigh, 1)}` : "—"}</span>
              </div>
              <div className="flex items-center justify-between text-[9px]">
                <span className="text-muted">52w range</span>
                <span className="font-semibold tabular-nums text-foreground">{s ? `${fmt(s.week52Low, 0)} – ${fmt(s.week52High, 0)}` : "—"}</span>
              </div>
              <div className="border-t border-border/60 pt-2">
                <FearGreedGauge value={s?.fearGreed ?? null} label={s?.fearGreedLabel ?? "—"} />
              </div>
            </div>
          </div>

          {/* Sparkline + turnover row */}
          <div className="grid grid-cols-3 items-center gap-3 border-t border-border/60 px-4 py-3 sm:grid-cols-[1.5fr_1fr_1fr_1fr]">
            <div className="col-span-3 min-w-0 sm:col-span-1">
              <Link href="/chart" className="block">
                <div className="flex items-center justify-between text-[9px] text-muted">
                  <span>NEPSE index · recent series</span>
                  <span className="font-bold text-primary">Full chart →</span>
                </div>
                {s?.sparkline && s.sparkline.length > 1 ? (
                  <Sparkline values={s.sparkline} className="h-10 w-full" />
                ) : (
                  <div className="mt-1 text-[9px] text-muted-light">Chart data not available</div>
                )}
              </Link>
            </div>
            <div className="text-center">
              <div className="text-[9px] uppercase tracking-wide text-muted">Turnover</div>
              <div className="text-xs font-bold tabular-nums">{s ? cr(s.totalValue) : "—"}</div>
            </div>
            <div className="text-center">
              <div className="text-[9px] uppercase tracking-wide text-muted">Volume</div>
              <div className="text-xs font-bold tabular-nums">{s ? int(s.totalVolume) : "—"}</div>
            </div>
            <div className="text-center">
              <div className="text-[9px] uppercase tracking-wide text-muted">Transactions</div>
              <div className="text-xs font-bold tabular-nums">{s ? int(s.totalTransactions) : "—"}</div>
            </div>
          </div>

          {/* Daily levels — shown only when a real day range exists */}
          {s?.pivot && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border/60 px-4 py-2 text-[10px]">
              <span className="font-semibold text-muted">दैनिक स्तर:</span>
              {([["S2", s.pivot.s2], ["S1", s.pivot.s1], ["P", s.pivot.p], ["R1", s.pivot.r1], ["R2", s.pivot.r2]] as Array<[string, number]>).map(([label, v]) => (
                <span
                  key={label}
                  className={`rounded px-1.5 py-0.5 tabular-nums ${label === "P" ? "bg-surface-2 font-bold text-foreground" : label.startsWith("S") ? "text-up" : "text-down"}`}
                >
                  {label} {fmt(v, 2)}
                </span>
              ))}
            </div>
          )}

          {/* Short, measured points */}
          <ul className="space-y-1 border-t border-border/60 px-4 py-2.5 text-[11px] leading-relaxed text-foreground-secondary">
            {summaryText.length ? (
              summaryText.map((p, i) => (
                <li key={i} className="flex gap-2">
                  <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-primary" />
                  <span>{p}</span>
                </li>
              ))
            ) : (
              <li className="text-muted">विश्लेषण लोड हुँदैछ…</li>
            )}
          </ul>

          {s?.recommendation && (
            <div className="flex items-center gap-2 border-t border-border/60 px-4 py-2 text-[11px]">
              <span className="font-semibold text-muted">सिफारिस:</span>
              <span className="font-bold text-foreground">{s.recommendation}</span>
            </div>
          )}
        </Panel>

        <Panel>
          <PanelHead icon="📑" title="Sub-Indices" hint="by sector" />
          <div className="grid grid-cols-[1fr_auto_auto_auto] gap-x-3 px-4 py-1.5 text-[9px] font-semibold uppercase tracking-wider text-muted">
            <span>Index</span><span className="text-right">Current</span><span className="text-right">Chng</span><span className="text-right">%</span>
          </div>
          <div className="max-h-[248px] overflow-y-auto">
            {(indices.data?.subIndices ?? []).length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-muted">No data available</div>
            ) : (
              (indices.data?.subIndices ?? []).map((r) => {
                const val = r.currentValue ?? r.close ?? 0;
                const ch = r.change ?? 0;
                const pc = r.perChange ?? 0;
                return (
                  <div key={r.index} className="grid grid-cols-[1fr_auto_auto] sm:grid-cols-[1fr_auto_auto_auto] items-center gap-x-2 border-b border-border/40 px-3 py-1.5 text-[11px] last:border-0">
                    <span className="truncate font-semibold text-foreground">{r.index}</span>
                    <span className="text-right tabular-nums text-foreground">{fmt(val, 2)}</span>
                    <span className={`hidden text-right tabular-nums sm:block ${chgCls(ch)}`}>{ch > 0 ? "+" : ""}{fmt(ch, 2)}</span>
                    <span className={`w-12 text-right font-semibold tabular-nums ${chgCls(pc)}`}>{pc > 0 ? "+" : ""}{fmt(pc, 2)}</span>
                  </div>
                );
              })
            )}
          </div>
        </Panel>
        </div>
      </section>

      <AccumulationPanel />

      {/* ── Signal leaderboard + movers ── */}
      <section className="grid grid-cols-1 gap-2 xl:grid-cols-2">
        {signalLeaderboard.length > 0 && (
          <Panel>
            <PanelHead icon="📊" title="Top Movers (measured)" hint={`Top ${signalLeaderboard.length} by % change`} />
            <div className="grid grid-cols-12 gap-1 border-b border-border/40 bg-surface-2/60 px-4 py-1.5 text-[8px] font-bold uppercase tracking-wide text-muted">
              <div className="col-span-3">Symbol</div>
              <div className="col-span-2 text-right">LTP</div>
              <div className="col-span-2 text-right">% Chg</div>
              <div className="col-span-2 text-right">Vol × avg</div>
              <div className="col-span-1 text-right">Turnover</div>
              <div className="col-span-2 text-center">Flow</div>
            </div>
            <div className="max-h-[224px] space-y-0.5 overflow-y-auto p-1.5">
              {signalLeaderboard.map((signal) => {
                const flowColor = signal.flow === "Buy" ? "text-up" : signal.flow === "Sell" ? "text-down" : "text-muted";
                const flowBg = signal.flow === "Buy" ? "bg-up-bg" : signal.flow === "Sell" ? "bg-down-bg" : "bg-surface-2";
                return (
                  <Link
                    key={signal.symbol}
                    href={`/stock/${signal.symbol}`}
                    className="grid grid-cols-12 items-center gap-1 rounded-md border border-transparent px-2 py-1.5 transition hover:border-border hover:bg-surface-2"
                  >
                    <div className="col-span-3 truncate text-[10px] font-bold text-foreground">{signal.symbol}</div>
                    <div className="col-span-2 text-right text-[10px] font-semibold tabular-nums text-foreground">{fmt(signal.ltp, 1)}</div>
                    <div className={`col-span-2 text-right text-[10px] font-bold tabular-nums ${chgCls(signal.changePercent)}`}>
                      {signal.changePercent > 0 ? "+" : ""}{fmt(signal.changePercent, 2)}%
                    </div>
                    <div className={`col-span-2 text-right text-[10px] font-semibold tabular-nums ${signal.volRatio >= 2 ? "text-up" : "text-muted"}`}>
                      {signal.volRatio.toFixed(1)}×
                    </div>
                    <div className="col-span-1 text-right text-[9px] tabular-nums text-muted">{cr(signal.turnover).replace("Rs. ", "")}</div>
                    <div className="col-span-2 flex justify-center">
                      <span className={`rounded px-1.5 py-0.5 text-[8px] font-bold ${flowBg} ${flowColor}`}>{signal.flow}</span>
                    </div>
                  </Link>
                );
              })}
            </div>
            <div className="truncate border-t border-border/50 bg-warning-bg px-3 py-1 text-[9px] text-warning">
              Flow: ±2% move · Not investment advice
            </div>
          </Panel>
        )}

        <MoversPanel movers={movers} />
      </section>

    </div>
  );
}

export default function Dashboard() {
  return (
    <Suspense fallback={<div className="mx-auto w-full max-w-[1600px] p-4 text-xs text-muted">Loading chart…</div>}>
      <DashboardInner />
    </Suspense>
  );
}
