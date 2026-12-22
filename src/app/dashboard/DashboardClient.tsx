"use client";
import { useState, useEffect } from "react";
import InstallAppPrompt from "@/components/InstallAppPrompt";
import TermsBanner from "@/components/TermsBanner";
import CosmicUniverse from "@/components/cosmic/CosmicUniverse";
import type { UniverseStats } from "@/components/cosmic/universeStats";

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
      <div className="absolute top-1/2 -translate-y-1/2 h-3 w-0.5 bg-foreground" style={{ left: `${pos}%` }} />
    </div>
  );
}

type IndexRow = { index: string; currentValue?: number; close?: number; change?: number; perChange?: number };

export default function DashboardClient({ initialMovers, initialStats }: { initialMovers: MoversResp | null; initialStats?: UniverseStats }) {
  const [movers, setMovers] = useState<MoversResp | null>(initialMovers);

  // Movers are already server-rendered (initialMovers). Only fetch immediately
  // when we have nothing; otherwise poll once a minute and keep the last good
  // payload on failure/empty responses (an empty payload never wipes the list).
  useEffect(() => {
    let alive = true;
    let inFlight = false;
    let ctrl: AbortController | null = null;
    const hasInitial = !!(initialMovers && (initialMovers.gainers?.length || initialMovers.losers?.length || initialMovers.volume?.length));
    const load = () => {
      if (!alive || inFlight) return;
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      inFlight = true;
      const c = new AbortController();
      ctrl = c;
      fetch("/api/movers", { cache: "no-store", signal: c.signal })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (alive && d && (d.gainers?.length || d.losers?.length || d.volume?.length || d.turnover?.length)) setMovers(d);
        })
        .catch(() => {
          /* aborted or network failure: keep the movers already shown */
        })
        .finally(() => {
          if (ctrl === c) ctrl = null;
          inFlight = false;
        });
    };
    const first = hasInitial ? window.setTimeout(load, 30_000) : window.setTimeout(load, 0);
    const id = window.setInterval(load, 30_000);
    const onVis = () => {
      if (typeof document === "undefined") return;
      if (document.visibilityState === "visible") load();
      else ctrl?.abort();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      alive = false;
      window.clearTimeout(first);
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
      ctrl?.abort();
    };
  }, [initialMovers]);

  return (
    <div className="mx-auto flex w-full max-w-[1600px] flex-col space-y-2.5">
      <TermsBanner />
      <div className="order-[-2]">
        <CosmicUniverse initialStats={initialStats} movers={movers} />
      </div>

      <InstallAppPrompt />
    </div>
  );
}
