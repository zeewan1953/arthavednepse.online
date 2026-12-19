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
  const [showCount, setShowCount] = useState(5);
  const [retryTick, setRetryTick] = useState(0);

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
      if (sortKey === "symbol") return a.symbol.localeCompare(b.symbol);
      const ca = a.changePct ?? -Infinity;
      const cb = b.changePct ?? -Infinity;
      return cb - ca;
    });
    return out;
  }, [rows, patternFilter, toneFilter, sectorFilter, query, sortKey]);

  const visible = filtered.slice(0, showCount);

  const sel = "h-7 rounded-md border border-border bg-background px-2 text-[11px] text-foreground outline-none focus:border-primary";

  return (
    <section aria-label="Candlestick Patterns" className="rounded-xl border border-border bg-surface">
      <div className="border-b border-border px-2.5 py-2">
        <div className="flex flex-wrap items-center justify-between gap-1">
          <h2 className="text-[12px] font-bold text-foreground">Candlestick Patterns</h2>
          <span className="text-[10px] text-muted tabular-nums">
            {data?.asOf ? `Last ${data.asOf}` : "Latest"}
            {data?.scanned != null ? ` · ${data.scanned} scanned` : ""}
          </span>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <input
            value={query}
            onChange={(e) => { setQuery(e.target.value.toUpperCase()); setShowCount(5); }}
            placeholder="Search symbol…"
            className="h-7 w-full max-w-[140px] rounded-md border border-border bg-background px-2 text-[11px] outline-none focus:border-primary"
          />
          <select value={patternFilter} onChange={(e) => { setPatternFilter(e.target.value); setShowCount(5); }} className={sel} aria-label="Candle type">
            <option value="ALL">All Candles</option>
            {allPatterns.map((p) => (
              <option key={p} value={p}>{p}</option>
            ))}
          </select>
          <select value={sectorFilter} onChange={(e) => { setSectorFilter(e.target.value); setShowCount(5); }} className={sel} aria-label="Sector">
            <option value="ALL">All Sectors</option>
            {sectors.map((sec) => (
              <option key={sec} value={sec}>{sec}</option>
            ))}
          </select>
          <select value={toneFilter} onChange={(e) => { setToneFilter(e.target.value as typeof toneFilter); setShowCount(5); }} className={sel} aria-label="Tone">
            <option value="ALL">All Tones</option>
            <option value="bullish">Bullish</option>
            <option value="bearish">Bearish</option>
            <option value="neutral">Neutral</option>
          </select>
          <select value={sortKey} onChange={(e) => setSortKey(e.target.value as typeof sortKey)} className={sel} aria-label="Sort">
            <option value="change">Sort: Change %</option>
            <option value="symbol">Sort: Symbol</option>
          </select>
        </div>
      </div>

      {err && (
        <div className="px-2.5 py-2 text-[11px] text-down">
          {err}{" "}
          <button onClick={() => { setErr(null); setRetryTick((v) => v + 1); }} className="ml-1 rounded-md border border-border px-2 py-0.5 text-[10px] font-semibold text-foreground hover:bg-surface-2">
            Retry
          </button>
        </div>
      )}

      {loading && !data && <p className="px-2.5 py-4 text-center text-xs text-muted">Loading…</p>}

      {data && data.s === "pending" && (
        <p className="px-2.5 py-4 text-center text-xs text-muted">{data.message ?? "No patterns on the last stored session yet."}</p>
      )}

      {data && data.s === "ok" && (
        <>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse">
              <thead>
                <tr className="border-b border-border bg-surface-2/40">
                  <th className="px-2 py-1.5 text-left text-[9px] font-bold uppercase tracking-wide text-muted">Symbol</th>
                  <th className="px-2 py-1.5 text-left text-[9px] font-bold uppercase tracking-wide text-muted">Pattern</th>
                  <th className="px-2 py-1.5 text-right text-[9px] font-bold uppercase tracking-wide text-muted">LTP</th>
                  <th className="px-2 py-1.5 text-right text-[9px] font-bold uppercase tracking-wide text-muted">Chg%</th>
                  <th className="px-2 py-1.5 text-left text-[9px] font-bold uppercase tracking-wide text-muted">Sector</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((r) => (
                  <tr key={r.symbol} className="border-b border-border/50 hover:bg-surface-2/60">
                    <td className="px-2 py-1 text-[11px]">
                      <span className="font-bold text-foreground">{r.symbol}</span>
                      {r.name ? <span className="block max-w-[120px] truncate text-[8px] text-muted">{r.name}</span> : null}
                    </td>
                    <td className="px-2 py-1">
                      <span className="flex flex-wrap gap-1">
                        {r.patterns.map((p, i) => (
                          <span key={p} className={`inline-block rounded px-1 py-0.5 text-[8px] font-bold ${toneCls(r.tones[i] ?? "neutral")}`}>
                            {p}
                          </span>
                        ))}
                      </span>
                    </td>
                    <td className="px-2 py-1 text-right text-[11px] font-bold text-foreground">{num(r.ltp)}</td>
                    <td className={`px-2 py-1 text-right text-[11px] font-bold ${r.changePct == null ? "text-muted" : r.changePct >= 0 ? "text-up" : "text-down"}`}>
                      {r.changePct == null ? "—" : `${r.changePct >= 0 ? "+" : ""}${num(r.changePct)}%`}
                    </td>
                    <td className="px-2 py-1 max-w-[100px] truncate text-[9px] text-muted">{r.sector ?? "—"}</td>
                  </tr>
                ))}
                {!visible.length && (
                  <tr>
                    <td colSpan={5} className="px-2 py-4 text-center text-[11px] text-muted">
                      No stocks match this filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {filtered.length > showCount && (
            <div className="flex justify-center border-t border-border px-2.5 py-2">
              <button
                onClick={() => setShowCount((c) => c + 5)}
                className="rounded-md border border-border px-3 py-1 text-[11px] font-semibold text-foreground hover:bg-surface-2"
              >
                See More ({filtered.length - showCount} remaining)
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
