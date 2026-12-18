"use client";
import { Suspense, useState, useEffect, useMemo } from "react";
import Link from "next/link";
import AccumulationPanel from "@/components/accumulation/AccumulationPanel";
import InstallAppPrompt from "@/components/InstallAppPrompt";
import TermsBanner from "@/components/TermsBanner";
import CosmicUniverse from "@/components/cosmic/CosmicUniverse";
import CollapsibleSection from "@/components/CollapsibleSection";
import { useSearchParams } from "next/navigation";
import { usePoll } from "@/lib/useLive";
import { getMarketSession } from "@/lib/market-hours";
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
  atr: number | null;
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

function IndTile({ label, value, sub, from, to }: { label: string; value: string; sub?: string; from: string; to: string }) {
  return (
    <div className="px-2.5 py-1.5">
      <div className="text-[8px] font-semibold uppercase tracking-wider text-muted">{label}</div>
      <div className="mt-0.5 flex items-baseline gap-1.5">
        <span className="text-xs font-extrabold tabular-nums" style={{ color: from }}>{value}</span>
        {sub && <span className="truncate text-[8px] font-semibold text-muted">{sub}</span>}
      </div>
      <div className="mt-1 h-1 w-full rounded-full" style={{ background: `linear-gradient(90deg, ${from}, ${to})` }} />
    </div>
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
  // Orange (fear) -> neutral -> green (greed) gradient arc.
  const color = value === null ? "#94A3B8" : v <= 44 ? "#F59E0B" : v <= 55 ? "#94A3B8" : "#22C55E";
  return (
    <div className="flex items-center gap-2">
      <svg viewBox="0 0 100 58" className="h-8 w-14 shrink-0" aria-hidden="true">
        <defs>
          <linearGradient id="fgGrad" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#F59E0B" />
            <stop offset="35%" stopColor="#FBBF24" />
            <stop offset="50%" stopColor="#E2E8F0" />
            <stop offset="65%" stopColor="#86EFAC" />
            <stop offset="100%" stopColor="#22C55E" />
          </linearGradient>
        </defs>
        <path d="M10 52 A42 42 0 0 1 90 52" fill="none" stroke="#EDF0F3" strokeWidth="10" strokeLinecap="round" />
        <path d="M10 52 A42 42 0 0 1 90 52" fill="none" stroke="url(#fgGrad)" strokeWidth="10" strokeLinecap="round" strokeDasharray={`${(v / 100) * 132} 132`} />
        <line x1="50" y1="52" x2={50 + 34 * Math.cos((angle * Math.PI) / 180)} y2={52 + 34 * Math.sin((angle * Math.PI) / 180)} stroke="#172033" strokeWidth="2.5" strokeLinecap="round" />
        <circle cx="50" cy="52" r="4" fill="#172033" />
      </svg>
      <div className="min-w-0">
        <div className="text-[11px] font-bold tabular-nums" style={{ color }}>{value === null ? "—" : value}</div>
        <div className="truncate text-[9px] font-semibold text-foreground">{label}</div>
        <div className="text-[8px] text-muted">Fear &amp; Greed · 0–100</div>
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
type MiniBar = { o: number; h: number; l: number; c: number };
const miniKey = (sym: string) => `ax-mini-bars:${sym.toUpperCase()}:v1`;
function parseMiniBars(j: any): MiniBar[] {
  if (!j || j.s !== "ok" || !Array.isArray(j.t) || !Array.isArray(j.c) || !Array.isArray(j.o)) return [];
  const out: MiniBar[] = [];
  for (let i = 0; i < j.t.length; i++) {
    const o = Number(j.o[i]), h = Number(j.h?.[i]), l = Number(j.l?.[i]), c = Number(j.c[i]);
    if (![o, h, l, c].every((n) => Number.isFinite(n) && n > 0)) continue;
    if (h < Math.max(o, c) || l > Math.min(o, c) || h < l) continue;
    out.push({ o, h, l, c });
  }
  return out;
}
function MiniCandles({ symbol }: { symbol: string }) {
  const [bars, setBars] = useState<MiniBar[] | null>(() => {
    // Instant render from the last saved bars (client only).
    if (typeof window === "undefined") return null;
    try {
      const raw = localStorage.getItem(miniKey(symbol));
      const parsed = raw ? (JSON.parse(raw) as MiniBar[]) : null;
      return Array.isArray(parsed) && parsed.length ? parsed : null;
    } catch { return null; }
  });
  useEffect(() => {
    let alive = true;
    // Read saved bars for this symbol immediately (covers symbol change).
    try {
      const raw = localStorage.getItem(miniKey(symbol));
      const parsed = raw ? (JSON.parse(raw) as MiniBar[]) : null;
      if (Array.isArray(parsed) && parsed.length) setBars(parsed);
    } catch { /* ignore */ }
    // Background refresh; keep old bars on failure.
    fetch(`/api/chart/udf/history?symbol=${encodeURIComponent(symbol)}&resolution=1D&countback=90`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!alive) return;
        const next = parseMiniBars(j);
        if (next.length) {
          setBars(next);
          try { localStorage.setItem(miniKey(symbol), JSON.stringify(next)); } catch { /* quota */ }
        } else {
          setBars((prev) => prev ?? []);
        }
      })
      .catch(() => { if (alive) setBars((prev) => prev ?? []); });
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
  const H = 36;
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
      <div className="flex items-center justify-between gap-2 border-b border-border/70 px-2.5 py-1.5">
        <h3 className="text-[10px] font-bold uppercase tracking-wider text-foreground">Market Movers</h3>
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

      <div className="grid grid-cols-[1fr_auto_auto_auto] gap-x-2 border-b border-border/40 px-2.5 py-0.5 text-[8px] font-semibold uppercase tracking-wider text-muted">
        <span>Symbol</span>
        <span className="text-right">LTP</span>
        <span className="text-right">Change</span>
        <span className="text-right">% Chg</span>
      </div>

      <div className="max-h-[190px] overflow-y-auto">
        {rows.length === 0 ? (
          <div className="px-3 py-5 text-center text-[11px] text-muted">No data available</div>
        ) : (
          rows.slice(0, 12).map((s) => (
            <Link
              href={`/stock/${s.symbol}`}
              key={s.symbol}
              className="grid grid-cols-[1fr_auto_auto_auto] items-center gap-x-2 border-b border-border/40 px-2.5 py-1 transition last:border-0 hover:bg-surface-2"
            >
              <div className="min-w-0">
                <span className="truncate text-[11px] font-bold text-foreground">{s.symbol}</span>
                {s.category && <span className="ml-1.5 hidden truncate text-[8px] text-muted sm:inline">{s.category}</span>}
              </div>
              <span className="text-right text-[10px] font-semibold tabular-nums text-foreground">{fmt(s.ltp, 2)}</span>
              <span className={`text-right text-[10px] tabular-nums ${chgCls(mPt(s))}`}>
                {mPt(s) > 0 ? "+" : ""}{fmt(mPt(s), 2)}
              </span>
              <span className={`w-12 rounded px-1 py-0.5 text-right text-[10px] font-bold tabular-nums ${mPct(s) >= 0 ? "bg-[#DCFCE7] text-[#22C55E]" : "bg-[#FEE2E2] text-[#F87171]"}`}>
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
  const [session, setSession] = useState<"open" | "pre-open" | "closed">("closed");
  const heat = usePoll<{ rows: Array<{ symbol: string; name?: string; sector?: string | null; close?: number; changePct: number }> }>("/api/stock-heatmap", 120_000);
  useEffect(() => {
    const upd = () => setSession(getMarketSession());
    upd();
    const id = setInterval(upd, 30_000);
    return () => clearInterval(id);
  }, []);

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
  // Keep the last known sub-indices on screen when a refresh returns none, so
  // the Sub-Indices panel never empties out between polls.
  const [stickySubs, setStickySubs] = useState<IndexRow[]>([]);
  useEffect(() => {
    if (indices.data?.subIndices?.length) setStickySubs(indices.data.subIndices);
  }, [indices.data]);
  const subIndicesToShow = indices.data?.subIndices?.length ? indices.data.subIndices : stickySubs;

  useEffect(() => {
    const load = () => fetch("/api/movers").then((r) => (r.ok ? r.json() : null)).then((d) => { if (d && (d.gainers?.length || d.losers?.length || d.volume?.length)) setMovers(d); }).catch(() => {});
    load();
    const id = setInterval(load, 60_000);
    return () => clearInterval(id);
  }, []);

  const s = summary.data ?? savedSummary;
  const tickerStocks = live.data?.data ?? [];
  const symbolList = useMemo(
    () => ["NEPSE", ...tickerStocks.map((t) => t.symbol).filter(Boolean).sort()],
    [tickerStocks],
  );

  const action = (s?.recommendation ?? "HOLD").split("(")[0].trim().toUpperCase();
  const actionCls =
    action.includes("SELL")
      ? "border-[#FCA5A5] bg-[#FEE2E2] text-[#F87171]"
      : action.includes("BUY")
        ? "border-[#86EFAC] bg-[#DCFCE7] text-[#22C55E]"
        : "border-[#E2E8F0] bg-[#F1F5F9] text-[#64748B]";

  const summaryText = useMemo(() => {
    if (!s?.points?.length) return [];
    return s.points.slice(0, 2);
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
    <div className="mx-auto flex w-full max-w-[1600px] flex-col space-y-2.5">
      <TermsBanner />
      <div className="order-[-2]">
        <CosmicUniverse />
      </div>
      {/* ── Stat grid: 2 KPI boxes ── */}
      <section className="order-[-1] grid grid-cols-2 gap-2">
        <Link
          href="/ai-analysis"
          title="AI Stock Analysis"
          aria-label="AI Stock Analysis"
          className="relative flex h-full flex-col overflow-hidden rounded-xl border border-accent/25 bg-surface p-2 shadow-sm transition duration-200 hover:shadow-md"
        >
          <span className="absolute inset-x-0 top-0 h-0.5 bg-accent" />
          <div className="flex items-start justify-between gap-2">
            <span className="truncate text-[9px] font-semibold uppercase tracking-wider text-muted">AI Stock Analysis</span>
            <span className="grid h-6 w-6 shrink-0 place-items-center rounded-md bg-accent/10 text-[11px] text-accent" aria-hidden="true">🤖</span>
          </div>
          <div className="mt-1.5 flex flex-1 flex-col justify-center">
            <div className="truncate text-sm font-extrabold text-foreground">आजको विश्लेषण</div>
            <div className="text-[9px] text-muted">हेर्नुहोस् → · यो विश्लेषण मात्र हो, लगानी सल्लाह होइन।</div>
          </div>
        </Link>
        <Link
          href={`/chart?symbol=${encodeURIComponent(urlSymbol || "NEPSE INDEX")}`}
          title="Open full chart"
          aria-label="Open full chart"
          className="relative flex h-full flex-col overflow-hidden rounded-xl border border-gold/30 bg-surface p-2 shadow-sm transition duration-200 hover:shadow-md"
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

      {/* ── Market summary (moved to top) ── */}
      <section className="space-y-3">
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <Panel className="lg:col-span-2">
          <PanelHead
            icon="🧠"
            title="Market Summary"
          />

          {/* RSI / MACD / ATR strip — inside the panel */}
          <div className="grid grid-cols-3 divide-x divide-border/60 border-b border-border/60" aria-label="Market indicators">
            <IndTile
              label="RSI (14)"
              value={s?.rsi != null ? s.rsi.toFixed(2) : "—"}
              sub={s?.rsi != null ? (s.rsi >= 70 ? "Overbought" : s.rsi <= 30 ? "Oversold" : "Neutral") : undefined}
              from="#b45309"
              to="#fde68a"
            />
            <IndTile
              label="MACD"
              value={s?.macd ? `${s.macd.histogram >= 0 ? "+" : ""}${s.macd.histogram.toFixed(2)}` : "—"}
              sub={s?.macd ? (s.macd.histogram >= 0 ? "Bullish" : "Bearish") : undefined}
              from={s?.macd && s.macd.histogram < 0 ? "#b91c1c" : "#15803d"}
              to={s?.macd && s.macd.histogram < 0 ? "#fecaca" : "#bbf7d0"}
            />
            <IndTile
              label="ATR (14)"
              value={s?.atr != null ? s.atr.toFixed(2) : "—"}
              sub={s?.atr != null ? "Volatility" : undefined}
              from="#1d4ed8"
              to="#bfdbfe"
            />
          </div>

          <div className="grid grid-cols-1 gap-1.5 p-1.5 sm:grid-cols-4">
            {/* NEPSE live index + chart link */}
            <div className="min-w-0">
              <div className="flex items-baseline gap-2">
                <span className="text-sm font-extrabold tabular-nums text-foreground">{s ? fmt(s.nepseIndex, 2) : "—"}</span>
                <span className={`text-[11px] font-bold tabular-nums ${chgCls(s?.changePct)}`}>{s ? `${s.changePct > 0 ? "+" : ""}${fmt(s.changePct, 2)}%` : "—"}</span>
              </div>
              <div className="flex flex-wrap items-center gap-x-1 text-[9px] text-muted">
                <span className="inline-flex items-center gap-1 rounded px-1 py-0.5 text-[8px] font-bold uppercase tracking-wide" style={{
                  background: session === "open" ? "#DCFCE7" : session === "pre-open" ? "#FEF3C7" : "#F1F5F9",
                  color: session === "open" ? "#15803D" : session === "pre-open" ? "#B45309" : "#64748B",
                }}>
                  <span className="h-1.5 w-1.5 rounded-full" style={{ background: session === "open" ? "#22C55E" : session === "pre-open" ? "#F59E0B" : "#94A3B8" }} />
                  {session === "open" ? "Market Open" : session === "pre-open" ? "Pre-Open" : "Market Closed"}
                </span>
                <span>NEPSE Index{s ? ` · prev ${fmt(s.previousClose, 2)}` : ""}{s?.marketStatus ? ` · ${s.marketStatus}` : ""}</span>
              </div>
              <Link href="/chart" className="mt-1 inline-block text-[10px] font-bold text-primary hover:underline">Open NEPSE chart →</Link>
            </div>

            {/* Verdict + confidence ring */}
            <div className="flex items-center gap-3">
              <SegDonut
                size={34}
                stroke={5}
                parts={[{ v: s?.confidence ?? 0, color: "var(--gold)" }]}
                center={<span className="text-[11px] font-extrabold text-foreground">{s ? `${s.confidence}%` : "—"}</span>}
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
                size={34}
                stroke={5}
                parts={[
                  { v: breadth.up, color: "var(--up)" },
                  { v: breadth.dn, color: "var(--down)" },
                  { v: breadth.nc, color: "var(--muted-light)" },
                ]}
                center={<span className="text-[10px] font-bold tabular-nums text-foreground">{breadth.up}/{breadth.dn}</span>}
              />
              <div className="min-w-0 space-y-0.5 text-[10px]">
                <div className="font-semibold text-foreground">Market breadth</div>
                <div className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-up" /> {breadth.up} advancing</div>
                <div className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-down" /> {breadth.dn} declining</div>
                <div className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-muted-light" /> {breadth.nc} unchanged</div>
              </div>
            </div>

            {/* Measured signals only */}
            <div className="space-y-1">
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
                <span className="text-muted">ATR (14)</span>
                <span className="font-bold tabular-nums text-foreground">{s?.atr != null ? fmt(s.atr, 2) : "—"}</span>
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
          <div className="grid grid-cols-3 items-center gap-2 border-t border-border/60 px-2.5 py-1.5 sm:grid-cols-[1.5fr_1fr_1fr_1fr]">
            <div className="col-span-3 min-w-0 sm:col-span-1">
              <Link href="/chart" className="block">
                <div className="flex items-center justify-between text-[9px] text-muted">
                  <span>NEPSE index · recent series</span>
                  <span className="font-bold text-primary">Full chart →</span>
                </div>
                {s?.sparkline && s.sparkline.length > 1 ? (
                  <Sparkline values={s.sparkline} className="h-5 w-full" />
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
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 border-t border-border/60 px-2.5 py-1 text-[8px]">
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
          <ul className="space-y-0.5 border-t border-border/60 px-2.5 py-1 text-[9px] leading-snug text-foreground-secondary">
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
            <div className="flex items-center gap-2 border-t border-border/60 px-2.5 py-1 text-[9px]">
              <span className="font-semibold text-muted">सिफारिस:</span>
              <span className="font-bold text-foreground">{s.recommendation}</span>
            </div>
          )}
        </Panel>

        <Panel>
          <PanelHead icon="📑" title="Sub-Indices" hint="by sector" />
          <div className="grid grid-cols-[1fr_auto_auto_auto] gap-x-2 px-2.5 py-1 text-[8px] font-semibold uppercase tracking-wider text-muted">
            <span>Index</span><span className="text-right">Current</span><span className="text-right">Chng</span><span className="text-right">%</span>
          </div>
          <div className="max-h-[196px] overflow-y-auto">
            {subIndicesToShow.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-muted">No data available</div>
            ) : (
              (subIndicesToShow).map((r) => {
                const val = r.currentValue ?? r.close ?? 0;
                const ch = r.change ?? 0;
                const pc = r.perChange ?? 0;
                return (
                  <div key={r.index} className="grid grid-cols-[1fr_auto_auto] sm:grid-cols-[1fr_auto_auto_auto] items-center gap-x-2 border-b border-border/40 px-2.5 py-1 text-[10px] last:border-0">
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

      {/* ── Market Movers (left) + Accumulation/Distribution (right) ── */}
      <section className="grid grid-cols-1 items-start gap-2 lg:grid-cols-2">
        <MoversPanel movers={movers} />
        <CollapsibleSection title="Accumulation / Distribution" summary="Tap to expand">
          <AccumulationPanel />
        </CollapsibleSection>
      </section>

      {/* ── Stock Heatmap (Daily Change %) — compact responsive mosaic ── */}
      <CollapsibleSection title="Stock Heatmap (Daily Change %)" summary={`${heat.data?.rows?.length ?? 0} stocks`}>
        <div className="mb-1 flex items-center justify-between gap-2">
          <span className="text-[9px] text-muted">{heat.data?.rows?.length ?? 0} stocks</span>
        </div>
        {heat.loading && !heat.data ? (
          <div className="flex items-center justify-center py-4">
            <div className="h-4 w-4 animate-spin rounded-full border-2 border-border border-t-primary" />
            <span className="ml-2 text-[10px] text-muted">Loading heatmap...</span>
          </div>
        ) : (heat.data?.rows?.length ?? 0) === 0 ? (
          <div className="py-4 text-center text-[10px] text-muted">No heatmap data.</div>
        ) : (
          <div className="max-h-[230px] overflow-y-auto overflow-x-hidden overscroll-contain pr-0.5 sm:max-h-[270px] lg:max-h-[310px]">
            <div className="heatmap-tiles grid grid-cols-4 gap-[2px] sm:grid-cols-6 md:grid-cols-8 lg:grid-cols-10 xl:grid-cols-12 2xl:grid-cols-14" style={{ gridAutoRows: "30px" }}>
              {[...(heat.data?.rows ?? [])]
                .sort((a, b) => Math.abs(b.changePct) - Math.abs(a.changePct) || a.symbol.localeCompare(b.symbol))
                .map((r) => {
                  const pct = Number(r.changePct);
                  const bg =
                    pct === 0
                      ? "#616161"
                      : pct > 0
                        ? pct <= 3
                          ? "#00A83B"
                          : pct <= 7
                            ? "#00C853"
                            : "#00E676"
                        : Math.abs(pct) <= 3
                          ? "#E53935"
                          : Math.abs(pct) <= 7
                            ? "#D50000"
                            : "#B71C1C";
                  const label = `${pct >= 0 ? "+" : ""}${pct.toFixed(1)}%`;
                  return (
                    <Link
                      key={r.symbol}
                      href={`/stock/${encodeURIComponent(r.symbol)}`}
                      title={`${r.symbol} ${label}`}
                      aria-label={`${r.symbol} ${label}`}
                      className="no-min-touch flex h-full w-full flex-col items-center justify-center overflow-hidden rounded-[3px] px-0.5 text-center text-white transition hover:brightness-110 focus:outline-none focus:ring-1 focus:ring-white/70 active:brightness-90"
                      style={{ backgroundColor: bg }}
                    >
                      <span className="max-w-full truncate text-[9px] font-bold leading-none sm:text-[10px] lg:text-[11px]">
                        {r.symbol}
                      </span>
                      <span className="max-w-full truncate text-[8px] font-bold leading-none sm:text-[9px]">
                        {label}
                      </span>
                    </Link>
                  );
                })}
            </div>
          </div>
        )}
      </CollapsibleSection>
      <InstallAppPrompt />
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
