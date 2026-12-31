"use client";
import { useState, useEffect, useMemo, Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import InstallAppPrompt from "@/components/InstallAppPrompt";
import TermsBanner from "@/components/TermsBanner";
import CosmicUniverse from "@/components/cosmic/CosmicUniverse";
import NepseTradingSummary from "@/components/NepseTradingSummary";

import { readCache, writeCache } from "@/lib/clientCache";
import { isNepseSessionMinute } from "@/lib/charting/intraday-calendar";
import { subscribeUnifiedStream } from "@/lib/useMarketStream";
import type { UniverseStats } from "@/components/cosmic/universeStats";
import type { NepseIndex } from "@/lib/types";

// ─── Types ───────────────────────────────────────────────────────────────────
type Mover = {
  symbol: string;
  ltp: number;
  points?: number;
  pointChange?: number;
  percentage?: number;
  percentageChange?: number;
  volume?: number;
  turnover?: number;
  category?: string;
};
const mPt = (m: Mover) => m.points ?? m.pointChange ?? 0;
const mPct = (m: Mover) => m.percentage ?? m.percentageChange ?? 0;
type MoversResp = { gainers: Mover[]; losers: Mover[]; volume: Mover[]; turnover: Mover[] };

type Summary = {
  nepseIndex: number;
  change: number;
  changePct: number;
  previousClose: number;
  dayHigh: number;
  dayLow: number;
  week52High: number;
  week52Low: number;
  upCount: number;
  downCount: number;
  flatCount: number;
  totalValue: number;
  totalVolume: number;
  totalTransactions: number;
  marketStatus: string;
  sparkline: number[];
  syncOk: boolean;
  syncedAt: number | null;
  source: string;
};

type NewsItem = {
  id: string;
  title: string;
  image?: string;
  category?: string;
  time?: string;
};

// ─── Formatting helpers ──────────────────────────────────────────────────────
type Num = number | null | undefined;
const fmt = (n: Num, dp = 2) =>
  n === null || n === undefined || Number.isNaN(n)
    ? "—"
    : n.toLocaleString("en-IN", { minimumFractionDigits: dp, maximumFractionDigits: dp });
const fmtInt = (n: Num) =>
  n === null || n === undefined || Number.isNaN(n) ? "—" : Math.round(n).toLocaleString("en-IN");
const fmtArba = (n: Num) => {
  if (n === null || n === undefined || Number.isNaN(n) || n <= 0) return "—";
  if (n >= 1e9) return `Rs. ${(n / 1e9).toFixed(2)} Arba`;
  if (n >= 1e7) return `Rs. ${(n / 1e7).toFixed(2)} Cr`;
  return `Rs. ${n.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
};
const fmtShares = (n: Num) => {
  if (n === null || n === undefined || Number.isNaN(n) || n <= 0) return "—";
  if (n >= 1e7) return `${(n / 1e7).toFixed(2)} Cr`;
  if (n >= 1e5) return `${(n / 1e5).toFixed(2)} L`;
  return fmtInt(n);
};

// ─── Tiny inline SVG area sparkline (real data only) ────────────────────────
function AreaSparkline({
  values,
  stroke = "#0866E8",
  fill = "rgba(8, 102, 232, 0.14)",
  height = 46,
}: {
  values: number[];
  stroke?: string;
  fill?: string;
  height?: number;
}) {
  if (!values || values.length < 2) {
    return <div className="h-[46px] w-20 rounded bg-[#F4F8FF]" aria-hidden="true" />;
  }
  const w = 110;
  const h = height;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pts = values.map((v, i) => {
    const x = (i / (values.length - 1)) * w;
    const y = h - 4 - ((v - min) / span) * (h - 8);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const area = `0,${h} ${pts.join(" ")} ${w},${h}`;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-[46px] w-[96px] shrink-0" preserveAspectRatio="none" aria-hidden="true">
      <polygon points={area} fill={fill} />
      <polyline points={pts.join(" ")} fill="none" stroke={stroke} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// ─── Clean SVG Index Trend Chart (real series: 1D sparkline or daily closes) ──
function IndexTrendChart({
  values,
  isUp,
  previousClose,
  labels,
  caption,
}: {
  values: number[];
  isUp: boolean;
  previousClose?: number;
  /** Date labels for daily ranges (first..last), used on the x axis. */
  labels?: string[];
  caption?: string;
}) {
  if (!values || values.length < 2) {
    return (
      <div className="flex h-[220px] flex-col items-center justify-center rounded-[10px] border border-dashed border-[#DCE6F5] bg-[#F7FAFF] text-center">
        <p className="text-sm font-semibold text-[#10264B]">Index chart data loading or unavailable</p>
        <p className="mt-1 text-xs text-[#7C8BA3]">{caption ?? "Waiting for real NEPSE index prices."}</p>
      </div>
    );
  }

  const w = 720;
  const h = 230;
  const padL = 12;
  const padR = 64;
  const padT = 18;
  const padB = 26;
  const min = Math.min(...values, previousClose && previousClose > 0 ? previousClose : Infinity);
  const max = Math.max(...values, previousClose && previousClose > 0 ? previousClose : -Infinity);
  const span = max - min || 1;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const yOf = (v: number) => padT + (1 - (v - min) / span) * plotH;
  const xOf = (i: number) => padL + (i / (values.length - 1)) * plotW;

  // Smooth curve through the real points (no invented values between them).
  const pts = values.map((v, i) => ({ x: xOf(i), y: yOf(v) }));
  let linePath = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = p1.y + (p2.y - p0.y) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = p2.y - (p3.y - p1.y) / 6;
    linePath += ` C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  const areaPath = `${linePath} L ${(padL + plotW).toFixed(1)} ${(padT + plotH).toFixed(1)} L ${padL} ${(padT + plotH).toFixed(1)} Z`;
  const stroke = isUp ? "#0AA64F" : "#E53945";
  const fillTop = isUp ? "rgba(10, 166, 79, 0.26)" : "rgba(229, 57, 69, 0.26)";
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => min + (1 - t) * span);
  const lastPt = pts[pts.length - 1];
  const firstPt = pts[0];
  const lastVal = values[values.length - 1];
  const gradId = "dash-index-area";

  return (
    <div className="relative w-full overflow-hidden rounded-[10px] border border-[#E7EEF9] bg-gradient-to-b from-[#F9FBFF] to-white">
      <svg viewBox={`0 0 ${w} ${h}`} className="h-[200px] w-full" preserveAspectRatio="none" role="img" aria-label={`NEPSE Index line chart, latest ${lastVal.toFixed(2)}`}>
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={fillTop} />
            <stop offset="100%" stopColor="rgba(255,255,255,0)" />
          </linearGradient>
        </defs>
        {ticks.map((tv, i) => {
          const y = yOf(tv);
          return (
            <g key={i}>
              <line x1={padL} x2={w - padR} y1={y} y2={y} stroke="#EDF2F9" strokeWidth={1} />
              <text x={w - padR + 8} y={y + 4} fill="#7C8BA3" fontSize="11" fontWeight="500">
                {tv.toFixed(0)}
              </text>
            </g>
          );
        })}
        {previousClose && previousClose > 0 && previousClose >= min && previousClose <= max && (
          <g>
            <line
              x1={padL}
              x2={w - padR}
              y1={yOf(previousClose)}
              y2={yOf(previousClose)}
              stroke="#94A3B8"
              strokeWidth={1}
              strokeDasharray="4 4"
            />
            <text x={padL + 4} y={yOf(previousClose) - 4} fill="#94A3B8" fontSize="9.5" fontWeight="600">
              Prev close {previousClose.toFixed(2)}
            </text>
          </g>
        )}
        <path d={areaPath} fill={`url(#${gradId})`} />
        <path d={linePath} fill="none" stroke={stroke} strokeWidth={2.3} strokeLinejoin="round" strokeLinecap="round" />
        <circle cx={firstPt.x} cy={firstPt.y} r={2.4} fill={stroke} />
        <circle cx={lastPt.x} cy={lastPt.y} r={7} fill={stroke} opacity={0.16} />
        <circle cx={lastPt.x} cy={lastPt.y} r={3.6} fill="#fff" stroke={stroke} strokeWidth={2.2} />
        {labels && labels.length === values.length && labels.length >= 2 && (
          <g fill="#7C8BA3" fontSize="10" fontWeight="500">
            <text x={padL} y={h - 7} textAnchor="start">{labels[0]}</text>
            <text x={padL + plotW / 2} y={h - 7} textAnchor="middle">{labels[Math.floor(labels.length / 2)]}</text>
            <text x={padL + plotW} y={h - 7} textAnchor="end">{labels[labels.length - 1]}</text>
          </g>
        )}
      </svg>
    </div>
  );
}

// ─── Metric Summary Card ─────────────────────────────────────────────────────
function MetricSummaryCard({
  label,
  value,
  subText,
  subPositive,
  iconBg,
  iconColor,
  iconPath,
  sparkValues,
  sparkStroke,
  sparkFill,
}: {
  label: string;
  value: string;
  subText?: string;
  subPositive?: boolean | null;
  iconBg: string;
  iconColor: string;
  iconPath: string;
  sparkValues?: number[];
  sparkStroke: string;
  sparkFill: string;
}) {
  return (
    <div className="ref-card flex items-start gap-2.5 p-3">
      <div
        className="grid h-8 w-8 shrink-0 place-items-center rounded-[8px]"
        style={{ background: iconBg, color: iconColor }}
      >
        <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d={iconPath} />
        </svg>
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[11px] font-medium text-[#526581]">{label}</div>
        <div className="mt-0.5 truncate text-[16px] font-extrabold leading-tight tabular-nums text-[#10264B]" suppressHydrationWarning>
          {value}
        </div>
        {subText ? (
          <div
            className="mt-0.5 flex items-center gap-1 truncate text-[10.5px] font-semibold tabular-nums"
            style={{
              color:
                subPositive === true
                  ? "var(--positive)"
                  : subPositive === false
                    ? "var(--negative)"
                    : "var(--text-secondary)",
            }}
          >
            {subPositive === true && <span aria-hidden="true">▲</span>}
            {subPositive === false && <span aria-hidden="true">▼</span>}
            <span className="truncate">{subText}</span>
          </div>
        ) : null}
      </div>
      {sparkValues && sparkValues.length >= 2 && (
        <div className="hidden">
          <AreaSparkline values={sparkValues} stroke={sparkStroke} fill={sparkFill} />
        </div>
      )}
    </div>
  );
}

type IndexResp = { index?: NepseIndex[]; subIndices?: NepseIndex[] };

const INDEX_TIMEFRAMES = ["1D", "1W", "1M", "3M", "6M", "1Y"] as const;
type IndexTimeframe = (typeof INDEX_TIMEFRAMES)[number];
// Number of real daily bars shown for each range (trading days).
const INDEX_TF_BARS: Record<Exclude<IndexTimeframe, "1D">, number> = { "1W": 5, "1M": 22, "3M": 66, "6M": 132, "1Y": 252 };

function DashboardContent({
  initialMovers,
  initialStats,
}: {
  initialMovers: MoversResp | null;
  initialStats?: UniverseStats;
}) {
  const searchParams = useSearchParams();
  const viewMode = searchParams?.get("view");
  const focusParam = searchParams?.get("focus");

  const [movers, setMovers] = useState<MoversResp | null>(() => initialMovers ?? null);
  const [summary, setSummary] = useState<Summary | null>(() => null);
  const [mounted, setMounted] = useState(false);
  const [indices, setIndices] = useState<NepseIndex[]>(() => []);
  const [news, setNews] = useState<NewsItem[]>(() => []);
  const [socketNepse, setSocketNepse] = useState<{ ltp: number; pct: number | null; volume: number | null; value: number | null } | null>(null);
  const [moverTab, setMoverTab] = useState<"gainers" | "losers" | "volume" | "turnover">(
    focusParam === "losers" ? "losers" : "gainers",
  );
  // Index chart timeframe: 1D uses today's real sparkline; longer ranges load
  // real daily closes from the chart history API.
  const [indexTf, setIndexTf] = useState<IndexTimeframe>("1D");
  // Nepal (NPT) clock shown in place of the broken timeframe buttons.
  const [nepalNow, setNepalNow] = useState<Date>(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNepalNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const nepalTime = nepalNow.toLocaleTimeString("en-US", {
    timeZone: "Asia/Kathmandu", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true,
  });
  const nepalDate = nepalNow.toLocaleDateString("en-US", {
    timeZone: "Asia/Kathmandu", weekday: "short", day: "2-digit", month: "short", year: "numeric",
  });
  const [tfDaily, setTfDaily] = useState<{ tf: IndexTimeframe; values: number[]; labels: string[] } | null>(null);
  const [tfError, setTfError] = useState<string | null>(null);
  const [tfLoading, setTfLoading] = useState(false);

  useEffect(() => {
    if (indexTf === "1D") {
      setTfError(null);
      setTfLoading(false);
      return;
    }
    const bars = INDEX_TF_BARS[indexTf];
    let alive = true;
    setTfLoading(true);
    setTfError(null);
    fetch(`/api/chart/udf/history?symbol=${encodeURIComponent("NEPSE INDEX")}&resolution=1D&countback=${bars}&adjust=unadj`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`Chart data unavailable (${r.status})`))))
      .then((j) => {
        if (!alive) return;
        const values = Array.isArray(j?.c) ? (j.c as unknown[]).map(Number).filter((n) => Number.isFinite(n)) : [];
        if (j?.s !== "ok" || values.length < 2) {
          throw new Error(j?.errmsg || "No real index history found for this range.");
        }
        const times = Array.isArray(j?.t) ? (j.t as number[]) : [];
        const labels = times.map((t) =>
          new Date(t * 1000).toLocaleDateString("en-GB", { timeZone: "UTC", day: "2-digit", month: "short" }),
        );
        setTfDaily({ tf: indexTf, values, labels });
      })
      .catch((e) => {
        if (!alive) return;
        setTfDaily(null);
        setTfError(e instanceof Error ? e.message : "Chart data unavailable");
      })
      .finally(() => {
        if (alive) setTfLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [indexTf]);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (focusParam === "gainers" || focusParam === "losers") setMoverTab(focusParam);
  }, [focusParam]);

  // Live NEPSE index updates directly from the shared WebSocket/SSE stream (zero HTTP lag).
  useEffect(() => {
    return subscribeUnifiedStream((state) => {
      const row = state.rows.get("NEPSE") ?? state.rows.get("NEPSE INDEX");
      if (row && row.ltp && row.ltp > 0) {
        setSocketNepse({
          ltp: row.ltp,
          pct: row.pct ?? null,
          volume: row.volume ?? null,
          value: row.value ?? null,
        });
      }
    });
  }, []);

  // Load initial snapshots once + calm 60s background refresh (paused when tab hidden).
  useEffect(() => {
    // Hydrate from client cache after mount to avoid SSR/client mismatch.
    const cachedMovers = readCache<MoversResp>("dash:movers");
    if (cachedMovers) setMovers((prev) => prev ?? cachedMovers);
    const cachedSummary = readCache<Summary>("dash:summary");
    if (cachedSummary) setSummary(cachedSummary);
    const cachedIndices = readCache<NepseIndex[]>("dash:indices");
    if (cachedIndices) setIndices(cachedIndices);
    const cachedNews = readCache<NewsItem[]>("dash:news");
    if (cachedNews) setNews(cachedNews);

    let alive = true;
    const loadAll = () => {
      fetch("/api/nepse-summary", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (alive && d) {
            setSummary(d as Summary);
            writeCache("dash:summary", d);
          }
        })
        .catch(() => {});

      fetch("/api/indices", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d: IndexResp | null) => {
          if (!alive || !d) return;
          const rows = [...(d.index ?? []), ...(d.subIndices ?? []).slice(0, 3)];
          if (rows.length) {
            setIndices(rows);
            writeCache("dash:indices", rows);
          }
        })
        .catch(() => {});

      fetch("/api/movers", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (alive && d && (d.gainers?.length || d.losers?.length || d.volume?.length || d.turnover?.length)) {
            setMovers(d);
            writeCache("dash:movers", d);
          }
        })
        .catch(() => {});
    };

    loadAll();
    fetch("/api/news", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (alive && d?.news && Array.isArray(d.news)) {
          const top = d.news.slice(0, 5);
          setNews(top);
          writeCache("dash:news", top);
        }
      })
      .catch(() => {});

    const id = window.setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") loadAll();
    }, 60_000);

    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, []);

  // Preserve 3D Cosmic Universe view when explicitly requested from sub-tab
  if (viewMode === "universe") {
    return (
      <div className="mx-auto flex w-full max-w-[1600px] flex-col space-y-3">
        <div className="ref-card flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
          <div className="text-sm font-bold text-[#10264B]">3D Market Universe</div>
          <Link
            href="/dashboard"
            className="rounded-[8px] bg-[#0866E8] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0757C8]"
          >
            Back to Classic Dashboard
          </Link>
        </div>
        <CosmicUniverse initialStats={initialStats} movers={movers} />
      </div>
    );
  }

  // When the market is closed the socket (gateway) serves stale DB data, so
  // prefer the fresh API value (NEPSE direct) instead. When the market is open
  // prefer the socket for real-time SSE updates.
  const marketOpen = isNepseSessionMinute(Math.floor(Date.now() / 1000));
  const liveNepseValue = mounted
    ? marketOpen
      ? (socketNepse?.ltp ?? summary?.nepseIndex ?? 0)
      : (summary?.nepseIndex ?? socketNepse?.ltp ?? 0)
    : 0;
  const liveNepsePct = marketOpen
    ? (socketNepse?.pct ?? summary?.changePct ?? 0)
    : (summary?.changePct ?? socketNepse?.pct ?? 0);
  const liveNepseChange =
    summary?.previousClose && liveNepseValue > 0
      ? liveNepseValue - summary.previousClose
      : summary?.change ?? 0;
  const nepseUp = liveNepsePct >= 0;
  const activeMovers = (movers?.[moverTab] ?? []).slice(0, 6);
  const spark = summary?.sparkline ?? [];
  const isDailyTf = indexTf !== "1D";
  const tfMatch = isDailyTf && tfDaily?.tf === indexTf ? tfDaily : null;
  const chartValues = isDailyTf ? (tfMatch?.values ?? []) : spark;
  const chartUp = isDailyTf
    ? chartValues.length >= 2
      ? chartValues[chartValues.length - 1] >= chartValues[0]
      : nepseUp
    : nepseUp;

  const moverHeading = useMemo(() => {
    switch (moverTab) {
      case "losers": return "Top Losers";
      case "volume": return "Top Volume";
      case "turnover": return "Top Turnover";
      default: return "Top Gainers";
    }
  }, [moverTab]);

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-3">
      <TermsBanner />
      <div className="flex flex-wrap items-center gap-2">
        <Link href="/ai-analysis" className="rounded-[6px] bg-[#0866E8] px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-[#0757C8]">AI Stock Analysis</Link>
        <Link href="/about-stock" className="rounded-[6px] border border-[#DCE6F5] bg-[#F4F8FF] px-3 py-1.5 text-[12px] font-semibold text-[#10264B] hover:bg-[#EAF2FF]">About Stock</Link>
      </div>

      {/* Row 1: 4 Compact Market Summary Cards (2×2 on mobile, 4-col on desktop) */}
      <div className="grid grid-cols-2 gap-2.5">
        <MetricSummaryCard
          label={marketOpen ? "NEPSE Index (Live)" : "NEPSE Index (Last Close)"}
          value={liveNepseValue > 0 ? fmt(liveNepseValue) : "—"}
          subText={
            liveNepseValue > 0
              ? `${liveNepseChange >= 0 ? "+" : ""}${fmt(liveNepseChange)} (${liveNepsePct >= 0 ? "+" : ""}${liveNepsePct.toFixed(2)}%)`
              : undefined
          }
          subPositive={liveNepseValue > 0 ? nepseUp : null}
          iconBg="#EAF2FF"
          iconColor="#0866E8"
          iconPath="M3 17l6-6 4 4 8-8M17 7h4v4"
          sparkValues={spark}
          sparkStroke={nepseUp ? "#0AA64F" : "#E53945"}
          sparkFill={nepseUp ? "rgba(10,166,79,0.16)" : "rgba(229,57,69,0.16)"}
        />
        <MetricSummaryCard
          label="Total Turnover"
          value={fmtArba(summary?.totalValue)}
          subText={summary ? `Prev close: ${fmt(summary.previousClose)}` : undefined}
          subPositive={null}
          iconBg="#EAF2FF"
          iconColor="#0757C8"
          iconPath="M12 2v20M17 5H9.5a3.5 3.5 0 000 7h5a3.5 3.5 0 010 7H6"
          sparkValues={spark}
          sparkStroke="#0866E8"
          sparkFill="rgba(8,102,232,0.14)"
        />
        <MetricSummaryCard
          label="Total Traded Shares"
          value={fmtShares(summary?.totalVolume)}
          subText={summary ? `Adv ${summary.upCount} · Dec ${summary.downCount}` : undefined}
          subPositive={summary ? summary.upCount >= summary.downCount : null}
          iconBg="#EAF2FF"
          iconColor="#2379F2"
          iconPath="M17 20h5v-2a3 3 0 00-5.356-1.331M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.331M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0"
          sparkValues={spark}
          sparkStroke="#2379F2"
          sparkFill="rgba(35,121,242,0.14)"
        />
        <MetricSummaryCard
          label="Total Transactions"
          value={summary?.totalTransactions ? fmtInt(summary.totalTransactions) : "—"}
          subText={
            summary?.dayHigh && summary?.dayLow
              ? `H: ${fmt(summary.dayHigh, 0)} · L: ${fmt(summary.dayLow, 0)}`
              : undefined
          }
          subPositive={null}
          iconBg="#EAF2FF"
          iconColor="#002863"
          iconPath="M3 21h18M4 18h16M6 18V9m4 9V9m4 9V9m4 9V9M2 9l10-6 10 6"
          sparkValues={spark}
          sparkStroke="#E9A23B"
          sparkFill="rgba(233,162,59,0.16)"
        />
      </div>

      {/* Market Breadth strip (visual advance/decline sentiment from real counts) */}
      {summary && (summary.upCount + summary.downCount + summary.flatCount > 0) && (() => {
        const total = summary.upCount + summary.downCount + summary.flatCount;
        const upW = (summary.upCount / total) * 100;
        const flatW = (summary.flatCount / total) * 100;
        const downW = (summary.downCount / total) * 100;
        return (
          <section className="ref-card flex flex-col gap-2 px-4 py-3">
            <div className="shrink-0 text-[12px] font-bold text-[#10264B]">Market Breadth</div>
            <div className="flex h-2.5 flex-1 overflow-hidden rounded-full bg-[#EAF2FF]" role="img" aria-label={`Advances ${summary.upCount}, Unchanged ${summary.flatCount}, Declines ${summary.downCount}`}>
              <div style={{ width: `${upW}%`, background: "var(--positive)" }} />
              <div style={{ width: `${flatW}%`, background: "#CBD5E1" }} />
              <div style={{ width: `${downW}%`, background: "var(--negative)" }} />
            </div>
            <div className="flex flex-wrap items-center gap-4 text-[12px] font-semibold tabular-nums">
              <span className="inline-flex items-center gap-1.5 text-[#0AA64F]">
                <span className="h-2 w-2 rounded-full bg-[#0AA64F]" />
                Adv {fmtInt(summary.upCount)} ({upW.toFixed(0)}%)
              </span>
              <span className="inline-flex items-center gap-1.5 text-[#526581]">
                <span className="h-2 w-2 rounded-full bg-[#94A3B8]" />
                Unch {fmtInt(summary.flatCount)}
              </span>
              <span className="inline-flex items-center gap-1.5 text-[#E53945]">
                <span className="h-2 w-2 rounded-full bg-[#E53945]" />
                Dec {fmtInt(summary.downCount)} ({downW.toFixed(0)}%)
              </span>
            </div>
          </section>
        );
      })()}

      {/* Row 2: NEPSE Index Chart (left 8 cols) + Top Movers Table (right 4 cols) */}
      <div className="grid grid-cols-1 gap-3">
        <section className="ref-card p-3">
          <div className="ref-card-header flex-wrap gap-2">
            <h2 className="ref-card-title text-[14.5px]">
              <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="#0866E8" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M4 19V9m5 10V5m5 14v-7m5 7V7" />
              </svg>
              NEPSE Index Chart
            </h2>
            <div className="flex items-center gap-1.5">
              <div className="rounded-[8px] border border-[#DCE6F5] bg-[#F4F8FF] px-2.5 py-1 text-right shadow-sm">
                <div className="text-[11px] font-bold tabular-nums text-[#10264B]">{nepalTime}</div>
                <div className="text-[9px] font-medium text-[#526581]">{nepalDate} · NPT</div>
              </div>
              <Link
                href="/chart?symbol=NEPSE"
                title="Open full chart"
                aria-label="Open full chart"
                className="inline-flex h-6 shrink-0 items-center gap-1 rounded-full border border-[#DCE6F5] bg-white px-2 text-[10.5px] font-bold text-[#10264B] transition-colors hover:border-[#0866E8] hover:text-[#0866E8]"
              >
                <svg width={12} height={12} viewBox="0 0 12 12" aria-hidden="true">
                  <rect x="1" y="3" width="2" height="6" fill="#FF0000" />
                  <rect x="5" y="1" width="2" height="8" fill="#008000" />
                  <rect x="9" y="4" width="2" height="5" fill="#FF0000" />
                </svg>
                Chart
              </Link>
            </div>
          </div>
          <IndexTrendChart
            values={chartValues}
            isUp={chartUp}
            previousClose={isDailyTf ? undefined : summary?.previousClose}
            labels={isDailyTf ? tfMatch?.labels : undefined}
            caption={
              isDailyTf
                ? tfLoading
                  ? "Loading real index history..."
                  : tfError ?? "No real index history found for this range."
                : undefined
            }
          />
          {isDailyTf && tfError && !tfLoading && (
            <p className="mt-1.5 text-[11px] font-medium text-[#E53945]">
              {tfError}
            </p>
          )}
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[#DCE6F5] pt-2.5 text-[12px] text-[#526581]">
            <div className="flex flex-wrap items-center gap-4">
              <span>52W High: <strong className="tabular-nums text-[#10264B]">{fmt(summary?.week52High)}</strong></span>
              <span>52W Low: <strong className="tabular-nums text-[#10264B]">{fmt(summary?.week52Low)}</strong></span>
              <span>Unchanged: <strong className="tabular-nums text-[#10264B]">{fmtInt(summary?.flatCount)}</strong></span>
            </div>
          </div>
        </section>

        <section className="ref-card flex flex-col p-3">
          <div className="ref-card-header flex-wrap">
            <h2 className="ref-card-title">
              <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="#0866E8" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M6 9H4.5a2.5 2.5 0 010-5H6m12 5h1.5a2.5 2.5 0 000-5H18M4 22h16M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22m7-7.34V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22M18 2H6v7a6 6 0 0012 0V2z" />
              </svg>
              {moverHeading}
            </h2>
            <div className="flex items-center gap-1 rounded-[8px] bg-[#F4F8FF] p-0.5">
              {([
                { k: "gainers", l: "Gain" },
                { k: "losers", l: "Lose" },
                { k: "volume", l: "Vol" },
                { k: "turnover", l: "Turn" },
              ] as const).map((t) => (
                <button
                  key={t.k}
                  type="button"
                  onClick={() => setMoverTab(t.k)}
                  className="rounded-[6px] px-2 py-1 text-[11px] font-semibold transition-colors"
                  style={
                    moverTab === t.k
                      ? { background: "#0866E8", color: "#FFFFFF" }
                      : { color: "#526581" }
                  }
                >
                  {t.l}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto rounded-[8px] border border-[#DCE6F5]">
            <table className="ref-table w-full text-left">
              <thead>
                <tr>
                  <th className="px-3 py-2">Symbol</th>
                  <th className="px-3 py-2 text-right">LTP (Rs.)</th>
                  <th className="px-3 py-2 text-right">Change</th>
                  <th className="px-3 py-2 text-right">% Chg</th>
                </tr>
              </thead>
              <tbody>
                {activeMovers.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-3 py-8 text-center text-xs text-[#7C8BA3]">
                      No mover data available yet.
                    </td>
                  </tr>
                ) : (
                  activeMovers.map((m) => {
                    const pt = mPt(m);
                    const pc = mPct(m);
                    const pos = pc >= 0;
                    return (
                      <tr key={m.symbol}>
                        <td className="px-3 py-2 font-bold text-[#10264B]">
                          <Link href={`/stock/${encodeURIComponent(m.symbol)}`} className="hover:text-[#0866E8]">
                            {m.symbol}
                          </Link>
                        </td>
                        <td className="px-3 py-2 text-right font-medium text-[#10264B]">{fmt(m.ltp)}</td>
                        <td
                          className="px-3 py-2 text-right font-semibold"
                          style={{ color: pt === 0 ? "#526581" : pt > 0 ? "var(--positive)" : "var(--negative)" }}
                        >
                          {pt > 0 ? "+" : ""}{fmt(pt)}
                        </td>
                        <td
                          className="px-3 py-2 text-right font-bold"
                          style={{ color: pc === 0 ? "#526581" : pos ? "var(--positive)" : "var(--negative)" }}
                        >
                          {pos ? "+" : ""}{pc.toFixed(2)}%
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Row 3: Market Summary Table (left 7 cols) + Latest News (right 5 cols) */}
      <div className="grid grid-cols-1 gap-3">
        <section className="ref-card p-3">
          <div className="ref-card-header">
            <h2 className="ref-card-title">
              <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="#0866E8" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M3 5h18v14H3V5zm0 5h18M9 10v9" />
              </svg>
              Market Summary
            </h2>
            <Link href="/market" className="text-[12.5px] font-semibold text-[#0866E8] hover:underline">
              View All →
            </Link>
          </div>
          <div className="overflow-x-auto rounded-[8px] border border-[#DCE6F5]">
            <table className="ref-table w-full text-left">
              <thead>
                <tr>
                  <th className="px-3 py-2.5">Index</th>
                  <th className="px-3 py-2.5 text-right">Current</th>
                  <th className="px-3 py-2.5 text-right">Change</th>
                  <th className="px-3 py-2.5 text-right">% Change</th>
                  <th className="px-3 py-2.5 text-right">High</th>
                  <th className="px-3 py-2.5 text-right">Low</th>
                </tr>
              </thead>
              <tbody>
                {indices.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-3 py-8 text-center text-xs text-[#7C8BA3]">
                      Loading market indices...
                    </td>
                  </tr>
                ) : (
                  indices.slice(0, 6).map((idx, i) => {
                    const ch = idx.change ?? 0;
                    const pc = idx.perChange ?? 0;
                    const pos = ch >= 0;
                    return (
                      <tr key={idx.index ?? i}>
                        <td className="px-3 py-2.5 font-semibold text-[#10264B]">{idx.index}</td>
                        <td className="px-3 py-2.5 text-right font-bold text-[#10264B]">{fmt(idx.currentValue ?? idx.close)}</td>
                        <td
                          className="px-3 py-2.5 text-right font-semibold"
                          style={{ color: ch === 0 ? "#526581" : pos ? "var(--positive)" : "var(--negative)" }}
                        >
                          {ch > 0 ? "+" : ""}{fmt(ch)}
                        </td>
                        <td
                          className="px-3 py-2.5 text-right font-semibold"
                          style={{ color: pc === 0 ? "#526581" : pc > 0 ? "var(--positive)" : "var(--negative)" }}
                        >
                          {pc > 0 ? "+" : ""}{pc.toFixed(2)}%
                        </td>
                        <td className="px-3 py-2.5 text-right text-[#526581]">{fmt(idx.high)}</td>
                        <td className="px-3 py-2.5 text-right text-[#526581]">{fmt(idx.low)}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="ref-card p-3">
          <div className="ref-card-header">
            <h2 className="ref-card-title">
              <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="#0866E8" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M4 5h14a2 2 0 012 2v12H4V5zm4 4h8m-8 4h8m-8 4h5" />
              </svg>
              Latest News
            </h2>
            <Link href="/news" className="text-[12.5px] font-semibold text-[#0866E8] hover:underline">
              View All →
            </Link>
          </div>
          {news.length === 0 ? (
            <div className="rounded-[8px] border border-dashed border-[#DCE6F5] bg-[#F4F8FF] px-4 py-8 text-center text-xs text-[#7C8BA3]">
              No news items available right now.
            </div>
          ) : (
            <ul className="divide-y divide-[#DCE6F5]">
              {news.slice(0, 4).map((item) => (
                <li key={item.id} className="py-2.5 first:pt-0 last:pb-0">
                  <Link href="/news" className="group flex items-start gap-3">
                    {item.image ? (
                      <img
                        src={item.image}
                        alt=""
                        className="h-12 w-16 shrink-0 rounded-[6px] border border-[#DCE6F5] object-cover"
                        onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }}
                      />
                    ) : (
                      <div className="grid h-12 w-16 shrink-0 place-items-center rounded-[6px] bg-[#EAF2FF] text-[10px] font-bold text-[#0866E8]">
                        NEWS
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="line-clamp-2 text-[13px] font-semibold text-[#10264B] group-hover:text-[#0866E8]">
                        {item.title}
                      </div>
                      <div className="mt-1 flex items-center gap-2 text-[11px] text-[#7C8BA3]">
                        {item.category && (
                          <span className="rounded bg-[#EAF2FF] px-1.5 py-0.5 text-[10px] font-semibold text-[#0757C8]">
                            {item.category}
                          </span>
                        )}
                        {item.time && (
                          <span>
                            {new Date(item.time).toLocaleDateString("en-CA")}
                          </span>
                        )}
                      </div>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Preserved existing trading summary panel */}
      <NepseTradingSummary />


      <InstallAppPrompt />
    </div>
  );
}

export default function DashboardClient(props: {
  initialMovers: MoversResp | null;
  initialStats?: UniverseStats;
}) {
  return (
    <Suspense fallback={<div className="p-6 text-center text-sm text-[#7C8BA3]">Loading dashboard...</div>}>
      <DashboardContent {...props} />
    </Suspense>
  );
}
