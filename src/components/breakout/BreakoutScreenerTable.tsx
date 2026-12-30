"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";

export type ScreenerSignal = {
  symbol: string;
  name?: string | null;
  sector?: string | null;
  state: "PRE_BREAKOUT" | "BREAKOUT" | "FAILED" | "BREAKDOWN";
  as_of: string;
  grade?: "A" | "B" | "HIDDEN" | null;
  close: number | null;
  level: number | null;
  level_label_ne?: string | null;
  volume_factor: number | null;
  confluence?: Array<{ price: number }>;
  pivots?: {
    weeklyClassic?: { R1?: number | null; S1?: number | null };
    aboveWeeklyPp?: boolean;
  } | null;
  [k: string]: unknown;
};

type Quote = {
  symbol: string;
  status: "ok" | "no_data" | "unknown_symbol";
  close?: number;
  changePct?: number | null;
};

type TypeFilter = "ALL" | "BREAKOUT" | "PRE_BREAKOUT" | "BREAKDOWN" | "FAILED";

const TYPE_META: Record<ScreenerSignal["state"], { label: string; cls: string }> = {
  BREAKOUT: { label: "Breakout", cls: "bg-emerald-500 text-white" },
  PRE_BREAKOUT: { label: "Pre-Breakout", cls: "bg-amber-400 text-amber-950" },
  BREAKDOWN: { label: "Breakdown", cls: "bg-red-500 text-white" },
  FAILED: { label: "Failed", cls: "bg-violet-500 text-white" },
};

const num = (n: number | null | undefined, dp = 0) =>
  n == null || !Number.isFinite(n)
    ? "—"
    : n.toLocaleString("en-IN", { minimumFractionDigits: dp, maximumFractionDigits: dp });

function trendOf(s: ScreenerSignal, q?: Quote): { label: string; up: boolean | null } {
  const chg = q?.changePct;
  if (chg != null && Number.isFinite(chg)) {
    if (chg > 0.05) return { label: "Up", up: true };
    if (chg < -0.05) return { label: "Down", up: false };
    return { label: "Sideways", up: null };
  }
  if (s.pivots?.aboveWeeklyPp === true) return { label: "Above PP", up: true };
  if (s.pivots?.aboveWeeklyPp === false) return { label: "Below PP", up: false };
  return { label: "—", up: null };
}

function strengthOf(s: ScreenerSignal): { label: string; tone: "up" | "down" | "warn" | "muted" } {
  if (s.grade === "A") return { label: "A · Strong", tone: "up" };
  if (s.grade === "B") return { label: "B · Moderate", tone: "warn" };
  if (s.grade === "HIDDEN") return { label: "Hidden", tone: "down" };
  const conf = s.confluence?.length ?? 0;
  if (conf >= 3) return { label: "Strong zone", tone: "up" };
  if (conf === 2) return { label: "Moderate", tone: "warn" };
  if (conf === 1) return { label: "Weak zone", tone: "muted" };
  return { label: "—", tone: "muted" };
}

function zoneOf(s: ScreenerSignal): string {
  const r1 = s.pivots?.weeklyClassic?.R1;
  const s1 = s.pivots?.weeklyClassic?.S1;
  if (r1 != null && s1 != null) return `${num(r1, 1)} / ${num(s1, 1)}`;
  if (s.level != null) return num(s.level, 1);
  return "—";
}

function breakoutPct(s: ScreenerSignal): { label: string; tone: "up" | "down" | "muted" } {
  if (s.level == null || s.close == null || s.level === 0) return { label: "—", tone: "muted" };
  const pct = ((s.close - s.level) / s.level) * 100;
  if (s.state === "BREAKDOWN") return { label: `${num(pct, 2)}%`, tone: "down" };
  return { label: `${pct >= 0 ? "+" : ""}${num(pct, 2)}%`, tone: pct >= 0 ? "up" : "down" };
}

function volSurgeOf(s: ScreenerSignal): { label: string; surge: boolean } {
  if (s.volume_factor == null || !Number.isFinite(s.volume_factor)) return { label: "—", surge: false };
  return { label: `${num(s.volume_factor, 1)}x`, surge: s.volume_factor >= 1.5 };
}

export default function BreakoutScreenerTable({
  signals,
  asOf,
  scanned,
  onPick,
}: {
  signals: ScreenerSignal[];
  asOf: string | null;
  scanned?: number;
  onPick?: (symbol: string) => void;
}) {
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("ALL");
  const [sectorFilter, setSectorFilter] = useState("ALL");
  const [query, setQuery] = useState("");
  const [sortKey, setSortKey] = useState<"date" | "change" | "vol" | "strength">("date");
  const [page, setPage] = useState(0);
  const [quotes, setQuotes] = useState<Record<string, Quote>>({});
  const PAGE_SIZE = 25;

  // Batch quotes for the visible universe (last saved session per symbol).
  useEffect(() => {
    const syms = [...new Set(signals.map((s) => s.symbol))].slice(0, 300);
    if (!syms.length) {
      setQuotes({});
      return;
    }
    let alive = true;
    fetch(`/api/chart/quotes?symbols=${encodeURIComponent(syms.join(","))}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { quotes: [] }))
      .then((j: { quotes?: Quote[] }) => {
        if (!alive) return;
        const map: Record<string, Quote> = {};
        for (const q of j.quotes ?? []) map[q.symbol] = q;
        setQuotes(map);
      })
      .catch(() => alive && setQuotes({}));
    return () => {
      alive = false;
    };
  }, [signals]);

  const sectors = useMemo(() => {
    const set = new Set<string>();
    for (const s of signals) if (s.sector) set.add(s.sector);
    return [...set].sort();
  }, [signals]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { ALL: signals.length };
    for (const s of signals) c[s.state] = (c[s.state] ?? 0) + 1;
    return c;
  }, [signals]);

  const rows = useMemo(() => {
    const q = query.trim().toUpperCase();
    let out = signals.filter((s) => {
      if (typeFilter !== "ALL" && s.state !== typeFilter) return false;
      if (sectorFilter !== "ALL" && s.sector !== sectorFilter) return false;
      if (q && !s.symbol.includes(q) && !(s.name ?? "").toUpperCase().includes(q)) return false;
      return true;
    });
    const gradeRank = (s: ScreenerSignal) => (s.grade === "A" ? 0 : s.grade === "B" ? 1 : s.grade === "HIDDEN" ? 3 : 2);
    out = [...out].sort((a, b) => {
      if (sortKey === "strength") return gradeRank(a) - gradeRank(b) || b.symbol.localeCompare(a.symbol);
      if (sortKey === "vol") return (b.volume_factor ?? -1) - (a.volume_factor ?? -1);
      if (sortKey === "change") {
        const ca = quotes[a.symbol]?.changePct ?? -Infinity;
        const cb = quotes[b.symbol]?.changePct ?? -Infinity;
        return cb - ca;
      }
      return (a.as_of < b.as_of ? 1 : -1) || a.symbol.localeCompare(b.symbol);
    });
    return out;
  }, [signals, typeFilter, sectorFilter, query, sortKey, quotes]);

  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const visible = rows.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  const th = "px-2 py-2 text-left text-[10px] font-bold uppercase tracking-wide text-muted whitespace-nowrap";
  const td = "px-2 py-1.5 text-xs tabular-nums";

  const typeBtn = (key: TypeFilter, label: string) => (
    <button
      key={key}
      onClick={() => {
        setTypeFilter(key);
        setPage(0);
      }}
      className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
        typeFilter === key ? "bg-primary text-white" : "text-muted hover:bg-surface-2 hover:text-foreground"
      }`}
    >
      {label} ({key === "ALL" ? signals.length : (counts[key] ?? 0)})
    </button>
  );

  return (
    <section aria-label="Breakout Stocks Screener" className="rounded-xl border border-border bg-surface">
      <div className="border-b border-border px-3 py-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-bold text-foreground">NEPSE Breakout Stocks</h2>
          <span className="text-[11px] text-muted">
            {asOf ? `As of ${asOf}` : "Latest stored scan"}
            {scanned != null ? ` · ${scanned} scanned` : ""}
          </span>
        </div>
        <p className="mt-0.5 text-[11px] text-muted">
          Breakout · Pre-Breakout · Breakdown · Failed — from the stored Breakout0 scan. Tap a row for detail, or the chart icon for the chart.
        </p>

        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {typeBtn("ALL", "All")}
          {typeBtn("BREAKOUT", "Breakout")}
          {typeBtn("PRE_BREAKOUT", "Pre-Breakout")}
          {typeBtn("BREAKDOWN", "Breakdown")}
          {typeBtn("FAILED", "Failed")}
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-2">
          <input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value.toUpperCase());
              setPage(0);
            }}
            placeholder="Search symbol or name…"
            className="h-8 w-full max-w-[200px] rounded-md border border-border bg-background px-2 text-xs outline-none focus:border-primary"
          />
          <select
            value={sectorFilter}
            onChange={(e) => {
              setSectorFilter(e.target.value);
              setPage(0);
            }}
            className="h-8 rounded-md border border-border bg-background px-2 text-xs text-muted outline-none focus:border-primary"
            aria-label="Sector"
          >
            <option value="ALL">All Sectors</option>
            {sectors.map((sec) => (
              <option key={sec} value={sec}>
                {sec}
              </option>
            ))}
          </select>
          <select
            value={sortKey}
            onChange={(e) => setSortKey(e.target.value as typeof sortKey)}
            className="h-8 rounded-md border border-border bg-background px-2 text-xs text-muted outline-none focus:border-primary"
            aria-label="Sort by"
          >
            <option value="date">Sort: Date</option>
            <option value="change">Sort: Change %</option>
            <option value="vol">Sort: Vol Surge</option>
            <option value="strength">Sort: Strength</option>
          </select>
          <span className="ml-auto text-[11px] text-muted tabular-nums">
            {rows.length} stocks
          </span>
        </div>
      </div>

      {!signals.length ? (
        <p className="px-3 py-8 text-center text-xs text-muted">
          No stored breakout signals yet. Run a scan on the Level Trading page first.
        </p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] border-collapse">
              <thead>
                <tr className="border-b border-border bg-surface-2/40">
                  <th className={th}>Symbol</th>
                  <th className={th}>Type</th>
                  <th className={th}>Date</th>
                  <th className={th}>Trend</th>
                  <th className={th}>Strength</th>
                  <th className={th}>Zone (R/S)</th>
                  <th className={`${th} text-right`}>LTP / Chg%</th>
                  <th className={`${th} text-right`}>Breakout</th>
                  <th className={`${th} text-right`}>Vol Surge</th>
                  <th className={th}>Sector</th>
                  <th className={th}>Chart</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((s) => {
                  const q = quotes[s.symbol];
                  const meta = TYPE_META[s.state];
                  const trend = trendOf(s, q);
                  const strength = strengthOf(s);
                  const bo = breakoutPct(s);
                  const vol = volSurgeOf(s);
                  const ltp = q?.close ?? s.close;
                  const chg = q?.changePct;
                  const strengthCls =
                    strength.tone === "up"
                      ? "text-up"
                      : strength.tone === "down"
                        ? "text-down"
                        : strength.tone === "warn"
                          ? "text-warning"
                          : "text-muted";
                  return (
                    <tr key={`${s.symbol}-${s.state}`} className="border-b border-border/50 hover:bg-surface-2/60">
                      <td className={td}>
                        {onPick ? (
                          <button onClick={() => onPick(s.symbol)} className="font-bold text-foreground hover:text-primary">
                            {s.symbol}
                          </button>
                        ) : (
                          <span className="font-bold text-foreground">{s.symbol}</span>
                        )}
                        {s.name ? <span className="block max-w-[180px] truncate text-[9px] text-muted">{s.name}</span> : null}
                      </td>
                      <td className={td}>
                        <span className={`inline-block rounded px-1.5 py-0.5 text-[9px] font-bold ${meta.cls}`}>{meta.label}</span>
                      </td>
                      <td className={`${td} whitespace-nowrap text-muted`}>{s.as_of}</td>
                      <td className={`${td} font-semibold ${trend.up === true ? "text-up" : trend.up === false ? "text-down" : "text-muted"}`}>
                        {trend.label}
                      </td>
                      <td className={`${td} font-semibold ${strengthCls}`}>{strength.label}</td>
                      <td className={`${td} text-muted`}>{zoneOf(s)}</td>
                      <td className={`${td} text-right`}>
                        <span className="font-bold text-foreground">{num(ltp, 2)}</span>
                        <span className={`block text-[10px] font-semibold ${chg == null ? "text-muted" : chg >= 0 ? "text-up" : "text-down"}`}>
                          {chg == null ? "—" : `${chg >= 0 ? "+" : ""}${num(chg, 2)}%`}
                        </span>
                      </td>
                      <td className={`${td} text-right font-bold ${bo.tone === "up" ? "text-up" : bo.tone === "down" ? "text-down" : "text-muted"}`}>
                        {bo.label}
                      </td>
                      <td className={`${td} text-right`}>
                        <span className={`font-bold ${vol.surge ? "text-up" : "text-foreground"}`}>{vol.label}</span>
                        {vol.surge ? <span className="block text-[9px] font-bold text-up">SURGE</span> : null}
                      </td>
                      <td className={`${td} max-w-[140px] truncate text-muted`}>{s.sector ?? "—"}</td>
                      <td className={td}>
                        <Link
                          href={`/chart?symbol=${encodeURIComponent(s.symbol)}`}
                          title={`Open ${s.symbol} chart`}
                          aria-label={`Open ${s.symbol} chart`}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border text-muted hover:bg-surface-2 hover:text-foreground"
                        >
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                            <path d="M3 3v18h18" />
                            <path d="M7 15l4-5 3 3 5-7" />
                          </svg>
                        </Link>
                      </td>
                    </tr>
                  );
                })}
                {!visible.length && (
                  <tr>
                    <td colSpan={11} className="px-2 py-6 text-center text-xs text-muted">
                      No stocks match this filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {rows.length > PAGE_SIZE && (
            <div className="flex items-center justify-between border-t border-border px-3 py-2 text-[11px] text-muted">
              <span className="tabular-nums">
                Page {safePage + 1} of {totalPages} · {rows.length} stocks
              </span>
              <div className="flex gap-1.5">
                <button
                  onClick={() => setPage((p) => Math.max(0, p - 1))}
                  disabled={safePage === 0}
                  className="rounded border border-border px-2 py-1 font-semibold hover:bg-surface-2 disabled:opacity-40"
                >
                  Prev
                </button>
                <button
                  onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                  disabled={safePage >= totalPages - 1}
                  className="rounded border border-border px-2 py-1 font-semibold hover:bg-surface-2 disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
