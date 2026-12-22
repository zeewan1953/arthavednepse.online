"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import styles from "@/components/cosmic/cosmic.module.css";

export type AdPeriodKey = "today" | "3d" | "7d" | "15d" | "1m";
const PERIODS: Array<{ key: AdPeriodKey; label: string }> = [
  { key: "3d", label: "3 Days" },
  { key: "7d", label: "7 Days" },
  { key: "15d", label: "15 Days" },
];

type Item = {
  symbol: string;
  companyName: string | null;
  sector: string | null;
  score: number;
  scoreBand: string;
  confidence: number;
  status: string;
  phase: string;
  phaseStart: string | null;
  phaseDurationSessions: number;
  confirmations: number;
  netQty: number;
  netAmt: number;
  balance: number | null;
  grossBuyQty: number;
  grossSellQty: number;
  priceChangePct: number | null;
  volumeRatio: number | null;
  rejectReasons?: string[];
  spark: Array<{ date: string; close: number | null; netQty: number }>;
};

type Resp = {
  s: string;
  items: Item[];
  nearMiss?: Item[];
  watchlist?: Array<{ symbol: string; reason: string; score: number; status: string }>;
  latestVerifiedDate: string | null;
  periodNote: string;
  error: string | null;
};

const num = (n: number | null | undefined, dp = 0) =>
  n == null ? "—" : Math.round(n).toLocaleString("en-IN", { maximumFractionDigits: dp });

function Spark({ item, color }: { item: Item; color: string }) {
  const pts = item.spark.filter((p) => p.close != null);
  if (pts.length < 2) return <div className="h-8 w-20 text-[9px] text-muted">no price</div>;
  const vals = pts.map((p) => p.close as number);
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = max - min || 1;
  const w = 80, h = 32;
  const line = pts.map((p, i) => `${(i / (pts.length - 1)) * w},${h - 2 - ((p.close! - min) / span) * (h - 4)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-8 w-20 shrink-0" preserveAspectRatio="none" aria-hidden="true">
      <polyline points={line} fill="none" stroke={color} strokeWidth={1.6} strokeLinejoin="round" />
    </svg>
  );
}


const cache = new Map<string, Resp>();
const lsKey = (k: string) => `ax-ad-top:${k}:v1`;
function readLs(k: string): Resp | null {
  try {
    const raw = localStorage.getItem(lsKey(k));
    if (!raw) return null;
    const j = JSON.parse(raw) as Resp;
    return j && (j.s === "ok" || j.s === "pending") ? j : null;
  } catch { return null; }
}
function writeLs(k: string, j: Resp) {
  try { localStorage.setItem(lsKey(k), JSON.stringify(j)); } catch { /* quota */ }
}

async function fetchTop(url: string, signal: AbortSignal): Promise<Resp> {
  const res = await fetch(url, { cache: "no-store", signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const j = (await res.json()) as Resp;
  if ((j as Resp).s !== "ok" && (j as Resp).s !== "pending") {
    throw new Error("Invalid server response");
  }
  return j;
}

export default function AccumulationPanel() {
  const [direction, setDirection] = useState<"ACCUMULATION" | "DISTRIBUTION">("ACCUMULATION");
  const [period, setPeriod] = useState<AdPeriodKey>("7d");
  const [data, setData] = useState<Resp | null>(() => (typeof window === "undefined" ? null : readLs("ACCUMULATION|7d")));
  const [showAll, setShowAll] = useState(false);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);
  const inflight = useRef<AbortController | null>(null);

  const load = useCallback(async (attempt = 0) => {
    const key = `${direction}|${period}`;
    const cached = cache.get(key) ?? readLs(key);
    if (cached) {
      if (!cache.has(key)) cache.set(key, cached);
      setData(cached);
      setErr(null);
    }
    inflight.current?.abort();
    const ctrl = new AbortController();
    inflight.current = ctrl;
    const timer = setTimeout(() => ctrl.abort(), 25_000);
    setLoading(true);
    try {
      const j = await fetchTop(
        `/api/accumulation/top?direction=${direction}&period=${period}&limit=${showAll ? 20 : 5}`,
        ctrl.signal,
      );
      if (ctrl.signal.aborted) return;
      cache.set(key, j);
      writeLs(key, j);
      setData(j);
      setErr(null);
      // Prefetch the opposite direction once so the other tab opens instantly.
      const otherDir = direction === "ACCUMULATION" ? "DISTRIBUTION" : "ACCUMULATION";
      const otherKey = `${otherDir}|${period}`;
      if (!cache.has(otherKey) && !readLs(otherKey)) {
        const oc = new AbortController();
        const ot = setTimeout(() => oc.abort(), 30_000);
        fetchTop(`/api/accumulation/top?direction=${otherDir}&period=${period}&limit=5`, oc.signal)
          .then((oj) => { cache.set(otherKey, oj); writeLs(otherKey, oj); })
          .catch(() => { /* optional prefetch */ })
          .finally(() => clearTimeout(ot));
      }
    } catch (e) {
      if (ctrl.signal.aborted && attempt === 0) {
        // Aborted by a newer load (tab/period switch) — stay loading for it.
        return;
      }
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
        return load(attempt + 1);
      }
      if (!ctrl.signal.aborted) {
        setErr("Could not load data. Check your connection and tap Retry.");
      }
    } finally {
      clearTimeout(timer);
      if (!ctrl.signal.aborted) setLoading(false);
      else if (inflight.current === ctrl) setLoading(false);
    }
  }, [direction, period, showAll]);

  useEffect(() => {
    void load();
    return () => inflight.current?.abort();
  }, [load, retryTick]);

  const up = direction === "ACCUMULATION";
  const color = up ? "#00cc44" : "#e60000";
  const items = data?.items ?? [];
  const nearMiss = data?.nearMiss ?? [];
  const showNearMiss = items.length === 0 && nearMiss.length > 0;

  return (
    <section className={styles.tableCard} style={{ "--surface": "rgba(255,255,255,0.04)", "--surface-2": "rgba(255,255,255,0.07)", "--border": "rgba(255,255,255,0.12)", "--fg": "#f4f6ff", "--muted": "#9ca8c5", "--primary": "#55ddf4", "--up": "#6ee7b7", "--down": "#fca5a5" } as any} aria-label="Accumulation and Distribution">
      <div className="flex flex-wrap items-center gap-1.5 border-b border-border/60 px-2.5 py-1.5">
        <div className="flex overflow-hidden rounded-lg border border-border" role="tablist" aria-label="Direction">
          {(["ACCUMULATION", "DISTRIBUTION"] as const).map((d) => (
            <button
              key={d}
              role="tab"
              aria-selected={direction === d}
              onClick={() => { setDirection(d); setShowAll(false); }}
              className="px-2 py-1 text-[9px] font-bold uppercase tracking-wide"
              style={direction === d ? { background: d === "ACCUMULATION" ? "#00cc44" : "#e60000", color: "#fff" } : { color: "var(--muted)" }}
            >
              {d === "ACCUMULATION" ? "Accumulation" : "Distribution"}
            </button>
          ))}
        </div>
        <div className="ml-auto flex flex-wrap gap-1" role="tablist" aria-label="Period">
          {PERIODS.map((p) => (
            <button
              key={p.key}
              role="tab"
              aria-selected={period === p.key}
              onClick={() => { setPeriod(p.key); setShowAll(false); }}
              className="rounded-md px-1.5 py-0.5 text-[9px] font-semibold"
              style={period === p.key ? { background: "#172033", color: "#fff" } : { background: "var(--surface-2)", color: "var(--muted)" }}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex items-center gap-1.5 truncate px-2.5 py-1 text-[9px] text-muted">
        {loading && (
          <span className="inline-block h-2 w-2 shrink-0 animate-spin rounded-full border border-border border-t-primary" aria-hidden="true" />
        )}
        <span className="truncate">
        {data?.periodNote || (loading ? "Loading verified broker data…" : "")}
        {data?.latestVerifiedDate ? ` · Last verified: ${data.latestVerifiedDate}` : ""}
        {" · Scores: BACKTEST PENDING"}
        </span>
      </div>

      {err && (
        <div className="px-2.5 py-1.5 text-[10px] text-down">
          {err}{" "}
          <button
            onClick={() => { setErr(null); setRetryTick((v) => v + 1); }}
            className="ml-1 rounded-md border border-border px-2 py-0.5 text-[10px] font-semibold text-foreground hover:bg-surface-2"
          >
            Retry
          </button>
        </div>
      )}

      {!loading && data && data.s === "pending" && (
        <div className="px-2.5 py-2 text-[10px] text-muted">
          <span className="font-bold text-foreground">PENDING DATA.</span>{" "}
          {data.error ?? "Verified broker data has not arrived for this window yet."} Previous verified results stay unchanged.
        </div>
      )}

      {loading && data && items.length === 0 && <div className="px-4 pb-4 text-[11px] text-muted">Refreshing…</div>}

      {items.length > 0 && (
        <div className="max-h-[190px] space-y-0.5 overflow-y-auto px-1.5 py-1">
          {items.map((it, i) => (
            <div key={it.symbol} className="flex items-center gap-2 rounded-lg px-1.5 py-1 hover:bg-surface-2">
              <span className="w-3 text-[9px] font-bold text-muted">{i + 1}</span>
              <Link href={`/accumulation/${encodeURIComponent(it.symbol)}?period=${period}`} className="min-w-0 flex-1">
                <span className="block truncate text-[10px] font-bold text-foreground">{it.symbol}</span>
                <span className="block truncate text-[8px] text-muted">Score {it.score} · Conf {it.confirmations}×</span>
              </Link>
              <span className="w-12 text-right text-[9px] font-bold tabular-nums" style={{ color }}>
                {it.balance == null ? "—" : `${it.balance}%`}
              </span>
            </div>
          ))}
          {!showAll && items.length >= 5 && (
            <button
              type="button"
              onClick={() => setShowAll(true)}
              className="w-full rounded-lg border border-border px-2 py-1 text-[9px] font-semibold text-primary hover:bg-surface-2"
            >
              See more
            </button>
          )}
        </div>
      )}

      {data && data.s === "ok" && items.length === 0 && (
        <div className="px-4 pb-4 text-[11px] text-muted">
          No {direction.toLowerCase()} stocks could be scored in this window
          {period === "today" ? " — Today has one session, and qualification needs 2+ sessions" : ""}. Stocks appear here once verified broker rows arrive.
          {" "}Last verified: {data.latestVerifiedDate ?? "none"}.
        </div>
      )}

      <div className="border-t border-border/50 px-2.5 py-1 text-[9px] text-muted">
        <Link href="/broker-analysis" className="font-semibold text-primary hover:underline">Broker Analysis →</Link>
      </div>
    </section>
  );
}
