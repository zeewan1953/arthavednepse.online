"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";

type Row = {
  symbol: string;
  name: string | null;
  sector: string | null;
  patterns: string[];
  tones: Array<"bullish" | "bearish" | "neutral">;
  date: string;
  open: number | null;
  high: number | null;
  low: number | null;
  ltp: number | null;
  change: number | null;
  changePct: number | null;
};

type Resp = {
  s: "ok" | "pending" | "error";
  asOf: string | null;
  scanned?: number;
  total?: number;
  patterns?: string[];
  data?: Row[];
  message?: string;
  error?: string;
};

const num = (n: number | null | undefined, dp = 2) =>
  n == null || !Number.isFinite(n)
    ? "—"
    : n.toLocaleString("en-IN", { minimumFractionDigits: dp, maximumFractionDigits: dp });

const toneCls = (t: Row["tones"][number]) =>
  t === "bullish" ? "bg-[#00cc44] text-white" : t === "bearish" ? "bg-[#e60000] text-white" : "bg-surface-2 text-muted";

export default function CandlePatternScreener() {
  const [data, setData] = useState<Resp | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [patternFilter, setPatternFilter] = useState("ALL");
  const [toneFilter, setToneFilter] = useState<"ALL" | "bullish" | "bearish" | "neutral">("ALL");
  const [sectorFilter, setSectorFilter] = useState("ALL");
  const [query, setQuery] = useState("");
  const [sortKey, setSortKey] = useState<"change" | "symbol">("change");
  const [page, setPage] = useState(0);
  const [retryTick, setRetryTick] = useState(0);
  const PAGE_SIZE = 25;

  useEffect(() => {
    let alive = true;
    let ctrl: AbortController | null = null;
    setLoading(true);
    setErr(null);
    (async () => {
      for (let attempt = 0; attempt < 3; attempt++) {
        if (!alive) return;
        ctrl = new AbortController();
        const timer = setTimeout(() => ctrl?.abort(), 30_000);
        try {
          const res = await fetch("/api/candle-patterns", { cache: "no-store", signal: ctrl.signal });
          clearTimeout(timer);
          const j = (await res.json()) as Resp;
          if (!alive) return;
          if (!res.ok || j.s === "error") throw new Error(j.error ?? `HTTP ${res.status}`);
          setData(j);
          return;
        } catch {
          clearTimeout(timer);
          if (!alive) return;
          if (attempt < 2) {
            await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
            continue;
          }
          setErr("Could not load data. Check your connection and tap Retry.");
        }
      }
    })();
    return () => {
      alive = false;
      ctrl?.abort();
    };
  }, [retryTick]);

  const rows = data?.data ?? [];
  const allPatterns = data?.patterns ?? [];
  const counts = useMemo(() => {
    const c = new Map<string, number>();
    for (const r of rows) for (const p of r.patterns) c.set(p, (c.get(p) ?? 0) + 1);
    return c;
  }, [rows]);
  const toneCounts = useMemo(() => {
    const c = { bullish: 0, bearish: 0, neutral: 0 };
    for (const r of rows) for (const t of r.tones) c[t]++;
    return c;
  }, [rows]);
  const sectors = useMemo(() => [...new Set(rows.map((r) => r.sector).filter(Boolean) as string[])].sort(), [rows]);

  const filtered = useMemo(() => {
    const q = query.trim().toUpperCase();
    let out = rows.filter((r) => {
      if (patternFilter !== "ALL" && !r.patterns.includes(patternFilter)) return false;
      if (toneFilter !== "ALL" && !r.tones.includes(toneFilter)) return false;
      if (sectorFilter !== "ALL" && r.sector !== sectorFilter) return false;
      if (q && !r.symbol.includes(q) && !(r.name ?? "").toUpperCase().includes(q)) return false;
      return true;
    });
    out = [...out].sort((a, b) => {
      if (sortKey === "symbol") {
        const c = a.symbol.localeCompare(b.symbol);
        return c !== 0 ? c : 0;
      }
      const ca = a.changePct ?? -Infinity;
      const cb = b.changePct ?? -Infinity;
      return cb - ca;
    });
    return out;
  }, [rows, patternFilter, toneFilter, sectorFilter, query, sortKey]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const visible = filtered.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  const th = "px-2 py-2 text-left text-[10px] font-bold uppercase tracking-wide text-muted whitespace-nowrap";
  const td = "px-2 py-1.5 text-xs tabular-nums";
  const pill = (active: boolean) =>
    `rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
      active ? "bg-primary text-white" : "text-muted hover:bg-surface-2 hover:text-foreground"
    }`;

  return (
    <section aria-label="Candlestick Patterns" className="mt-4 rounded-xl border border-border bg-surface">
      <div className="border-b border-border px-3 py-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-bold text-foreground">NEPSE Candlestick Patterns</h2>
          <span className="text-[11px] text-muted tabular-nums">
            {data?.asOf ? `Last session ${data.asOf}` : "Latest stored session"}
            {data?.scanned != null ? ` · ${data.scanned} scanned` : ""}
            {data?.total != null ? ` · ${data.total} with patterns` : ""}
          </span>
        </div>
        <p className="mt-0.5 text-[11px] text-muted">
          Patterns detected on the last stored daily candle. ShareHub-style screener — Pattern, OHLC and change. Tap a symbol for its chart.
        </p>

        <div className="mt-2 flex flex-wrap gap-1.5" aria-label="Pattern filter">
          <button className={pill(patternFilter === "ALL")} onClick={() => { setPatternFilter("ALL"); setPage(0); }}>
            All ({rows.length})
          </button>
          {allPatterns.map((p) => (
            <button key={p} className={pill(patternFilter === p)} onClick={() => { setPatternFilter(p); setPage(0); }}>
              {p} ({counts.get(p) ?? 0})
            </button>
          ))}
        </div>
        <div className="mt-1.5 flex flex-wrap gap-1.5" aria-label="Tone filter">
          <button className={pill(toneFilter === "bullish")} onClick={() => { setToneFilter("bullish"); setPage(0); }}>
            Bullish ({toneCounts.bullish})
          </button>
          <button className={pill(toneFilter === "bearish")} onClick={() => { setToneFilter("bearish"); setPage(0); }}>
            Bearish ({toneCounts.bearish})
          </button>
          <button className={pill(toneFilter === "neutral")} onClick={() => { setToneFilter("neutral"); setPage(0); }}>
            Neutral ({toneCounts.neutral})
          </button>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-2">
          <input
            value={query}
            onChange={(e) => { setQuery(e.target.value.toUpperCase()); setPage(0); }}
            placeholder="Search symbol or name…"
            className="h-8 w-full max-w-[200px] rounded-md border border-border bg-background px-2 text-xs outline-none focus:border-primary"
          />
          <select
            value={sectorFilter}
            onChange={(e) => { setSectorFilter(e.target.value); setPage(0); }}
            className="h-8 rounded-md border border-border bg-background px-2 text-xs text-muted outline-none focus:border-primary"
            aria-label="Sector"
          >
            <option value="ALL">All Sectors</option>
            {sectors.map((sec) => (
              <option key={sec} value={sec}>{sec}</option>
            ))}
          </select>
          <select
            value={sortKey}
            onChange={(e) => setSortKey(e.target.value as typeof sortKey)}
            className="h-8 rounded-md border border-border bg-background px-2 text-xs text-muted outline-none focus:border-primary"
            aria-label="Sort by"
          >
            <option value="change">Sort: Change %</option>
            <option value="symbol">Sort: Symbol</option>
          </select>
          <span className="ml-auto text-[11px] text-muted tabular-nums">{filtered.length} stocks</span>
        </div>
      </div>

      {err && (
        <div className="px-3 py-3 text-[11px] text-down">
          {err}{" "}
          <button
            onClick={() => { setErr(null); setRetryTick((v) => v + 1); }}
            className="ml-1 rounded-md border border-border px-2 py-0.5 text-[10px] font-semibold text-foreground hover:bg-surface-2"
          >
            Retry
          </button>
        </div>
      )}

      {loading && !data && <p className="px-3 py-6 text-center text-xs text-muted">Loading pattern data…</p>}

      {data && data.s === "pending" && (
        <p className="px-3 py-6 text-center text-xs text-muted">{data.message ?? "No patterns on the last stored session yet."}</p>
      )}

      {data && data.s === "ok" && (
        <>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] border-collapse">
              <thead>
                <tr className="border-b border-border bg-surface-2/40">
                  <th className={th}>Symbol</th>
                  <th className={th}>Pattern</th>
                  <th className={th}>Date</th>
                  <th className={`${th} text-right`}>Open</th>
                  <th className={`${th} text-right`}>High</th>
                  <th className={`${th} text-right`}>Low</th>
                  <th className={`${th} text-right`}>LTP</th>
                  <th className={`${th} text-right`}>Change</th>
                  <th className={`${th} text-right`}>Change %</th>
                  <th className={th}>Sector</th>
                  <th className={th}>Chart</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((r) => (
                  <tr key={r.symbol} className="border-b border-border/50 hover:bg-surface-2/60">
                    <td className={td}>
                      <span className="font-bold text-foreground">{r.symbol}</span>
                      {r.name ? <span className="block max-w-[170px] truncate text-[9px] text-muted">{r.name}</span> : null}
                    </td>
                    <td className={td}>
                      <span className="flex flex-wrap gap-1">
                        {r.patterns.map((p, i) => (
                          <span key={p} className={`inline-block rounded px-1.5 py-0.5 text-[9px] font-bold ${toneCls(r.tones[i] ?? "neutral")}`}>
                            {p}
                          </span>
                        ))}
                      </span>
                    </td>
                    <td className={`${td} whitespace-nowrap text-muted`}>{r.date}</td>
                    <td className={`${td} text-right text-muted`}>{num(r.open)}</td>
                    <td className={`${td} text-right text-muted`}>{num(r.high)}</td>
                    <td className={`${td} text-right text-muted`}>{num(r.low)}</td>
                    <td className={`${td} text-right font-bold text-foreground`}>{num(r.ltp)}</td>
                    <td className={`${td} text-right font-semibold ${r.change == null ? "text-muted" : r.change >= 0 ? "text-up" : "text-down"}`}>
                      {r.change == null ? "—" : `${r.change >= 0 ? "+" : ""}${num(r.change)}`}
                    </td>
                    <td className={`${td} text-right font-bold ${r.changePct == null ? "text-muted" : r.changePct >= 0 ? "text-up" : "text-down"}`}>
                      {r.changePct == null ? "—" : `${r.changePct >= 0 ? "+" : ""}${num(r.changePct)}%`}
                    </td>
                    <td className={`${td} max-w-[130px] truncate text-muted`}>{r.sector ?? "—"}</td>
                    <td className={td}>
                      <Link
                        href={`/chart?symbol=${encodeURIComponent(r.symbol)}`}
                        title={`Open ${r.symbol} chart`}
                        aria-label={`Open ${r.symbol} chart`}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border text-muted hover:bg-surface-2 hover:text-foreground"
                      >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                          <path d="M3 3v18h18" />
                          <path d="M7 15l4-5 3 3 5-7" />
                        </svg>
                      </Link>
                    </td>
                  </tr>
                ))}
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

          {filtered.length > PAGE_SIZE && (
            <div className="flex items-center justify-between border-t border-border px-3 py-2 text-[11px] text-muted">
              <span className="tabular-nums">
                Page {safePage + 1} of {totalPages} · {filtered.length} stocks
              </span>
              <div className="flex gap-1.5">
                <button onClick={() => setPage((p) => Math.max(0, p - 1))} disabled={safePage === 0} className="rounded border border-border px-2 py-1 font-semibold hover:bg-surface-2 disabled:opacity-40">
                  Prev
                </button>
                <button onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))} disabled={safePage >= totalPages - 1} className="rounded border border-border px-2 py-1 font-semibold hover:bg-surface-2 disabled:opacity-40">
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
