"use client";
import { useEffect, useMemo, useState } from "react";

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

type Tone = Row["tones"][number];

const num = (n: number | null | undefined, dp = 2) =>
  n == null || !Number.isFinite(n)
    ? "—"
    : n.toLocaleString("en-IN", { minimumFractionDigits: dp, maximumFractionDigits: dp });

const toneCls = (t: Tone) =>
  t === "bullish" ? "bg-[#00cc44] text-white" : t === "bearish" ? "bg-[#e60000] text-white" : "bg-surface-2 text-muted";

const TONE_ORDER: Tone[] = ["bullish", "bearish", "neutral"];
const TONE_LABEL: Record<Tone, string> = { bullish: "Bullish", bearish: "Bearish", neutral: "Neutral" };

const selCls =
  "h-8 min-w-0 flex-1 basis-[calc(50%-0.375rem)] rounded-md border border-border bg-background px-2 text-[11px] text-foreground outline-none focus:border-primary sm:basis-auto sm:flex-none";

export default function CandlePatternScreener() {
  const [data, setData] = useState<Resp | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [patternFilter, setPatternFilter] = useState("ALL");
  const [toneFilter, setToneFilter] = useState<"ALL" | Tone>("ALL");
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

  const toneCounts = useMemo(() => {
    const out: Record<Tone, number> = { bullish: 0, bearish: 0, neutral: 0 };
    for (const r of rows) for (const t of TONE_ORDER) if (r.tones.includes(t)) out[t] += 1;
    return out;
  }, [rows]);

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
  const filtersOn = patternFilter !== "ALL" || toneFilter !== "ALL" || sectorFilter !== "ALL" || query.trim() !== "";

  const resetFilters = () => {
    setPatternFilter("ALL");
    setToneFilter("ALL");
    setSectorFilter("ALL");
    setQuery("");
    setShowCount(5);
  };

  const onFilter = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setShowCount(5);
  };

  return (
    <section aria-label="Candlestick Patterns" className="overflow-hidden rounded-2xl border border-border bg-surface shadow-sm">
      {/* ── Head ── */}
      <div className="border-b border-border px-4 py-3 bg-gradient-to-r from-[#EAF1FF] to-transparent">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[13px] font-bold text-foreground">Candlestick Patterns</h2>
          <div className="flex items-center gap-1.5 text-[10px] tabular-nums text-muted">
            <span className="rounded-md border border-border px-1.5 py-0.5">
              {data?.asOf ? `Last ${data.asOf}` : "Latest"}
            </span>
            {data?.scanned != null && (
              <span className="rounded-md border border-border px-1.5 py-0.5">{data.scanned} scanned</span>
            )}
          </div>
        </div>

        {/* Tone tiles: tap to filter, tap again to clear */}
        {data?.s === "ok" && (
          <div className="mt-2.5 flex gap-1.5">
            {TONE_ORDER.map((t) => {
              const active = toneFilter === t;
              const color = t === "bullish" ? "var(--up, #00cc44)" : t === "bearish" ? "var(--down, #e60000)" : "var(--muted)";
              return (
                <button
                  key={t}
                  onClick={() => onFilter(setToneFilter)(active ? "ALL" : t)}
                  aria-pressed={active}
                  className="flex min-w-0 flex-1 items-center justify-between gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition"
                  style={{
                    borderColor: active ? color : "var(--border)",
                    background: active ? "var(--surface-2)" : "transparent",
                    color: "var(--fg)",
                  }}
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: color }} />
                    <span className="truncate">{TONE_LABEL[t]}</span>
                  </span>
                  <span className="tabular-nums text-muted">{toneCounts[t]}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Filters */}
        <div className="mt-2.5 flex flex-wrap items-stretch gap-1.5">
          <input
            value={query}
            onChange={(e) => onFilter(setQuery)(e.target.value.toUpperCase())}
            placeholder="Search symbol…"
            aria-label="Search symbol"
            className="h-8 w-full min-w-0 flex-1 basis-full rounded-md border border-border bg-background px-2 text-[11px] outline-none focus:border-primary"
          />
          <select
            value={patternFilter}
            onChange={(e) => onFilter(setPatternFilter)(e.target.value)}
            className={selCls}
            aria-label="Candle type"
          >
            <option value="ALL">All Candles</option>
            {allPatterns.map((p) => (
              <option key={p} value={p}>{p}</option>
            ))}
          </select>
          <select
            value={sectorFilter}
            onChange={(e) => onFilter(setSectorFilter)(e.target.value)}
            className={selCls}
            aria-label="Sector"
          >
            <option value="ALL">All Sectors</option>
            {sectors.map((sec) => (
              <option key={sec} value={sec}>{sec}</option>
            ))}
          </select>
          <select value={sortKey} onChange={(e) => setSortKey(e.target.value as typeof sortKey)} className={selCls} aria-label="Sort">
            <option value="change">Sort: Change %</option>
            <option value="symbol">Sort: Symbol</option>
          </select>
        </div>

        {data?.s === "ok" && (
          <div className="mt-2 flex items-center justify-between gap-2 text-[10px] text-muted">
            <span className="tabular-nums">
              Showing <span className="font-semibold text-foreground">{visible.length}</span> of {filtered.length}
              {filtered.length !== rows.length ? ` (${rows.length} total)` : ""}
            </span>
            {filtersOn && (
              <button
                onClick={resetFilters}
                className="rounded-md border border-border px-1.5 py-0.5 font-semibold text-foreground hover:bg-surface-2"
              >
                Clear filters
              </button>
            )}
          </div>
        )}
      </div>

      {err && (
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2 text-[11px] text-down">
          {err}
          <button
            onClick={() => { setErr(null); setRetryTick((v) => v + 1); }}
            className="rounded-md border border-border px-2 py-0.5 text-[10px] font-semibold text-foreground hover:bg-surface-2"
          >
            Retry
          </button>
        </div>
      )}

      {loading && !data && <p className="px-3 py-6 text-center text-xs text-muted">Loading…</p>}

      {data && data.s === "pending" && (
        <p className="px-3 py-6 text-center text-xs text-muted">
          {data.message ?? "No patterns on the last stored session yet."}
        </p>
      )}

      {data && data.s === "ok" && (
        <>
          {/* ── Phones: card rows (no sideways scroll) ── */}
          <ul className="divide-y divide-border">
            {visible.map((r) => (
              <li key={r.symbol} className="px-3 py-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-[12px] font-bold text-foreground">{r.symbol}</div>
                    {r.name ? <div className="truncate text-[9px] text-muted">{r.name}</div> : null}
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="text-[12px] font-bold tabular-nums text-foreground">{num(r.ltp)}</div>
                    <div
                      className={`text-[10px] font-bold tabular-nums ${
                        r.changePct == null ? "text-muted" : r.changePct >= 0 ? "text-up" : "text-down"
                      }`}
                    >
                      {r.changePct == null ? "—" : `${r.changePct >= 0 ? "+" : ""}${num(r.changePct)}%`}
                    </div>
                  </div>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-1">
                  {r.patterns.map((p, i) => (
                    <span key={p} className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${toneCls(r.tones[i] ?? "neutral")}`}>
                      {p}
                    </span>
                  ))}
                  {r.sector ? (
                    <span className="rounded border border-border px-1.5 py-0.5 text-[9px] text-muted">{r.sector}</span>
                  ) : null}
                </div>
              </li>
            ))}
            {!visible.length && <li className="px-3 py-6 text-center text-[11px] text-muted">No stocks match this filter.</li>}
          </ul>

          {/* ── Tablets and up: table ── */}
          <div className="hidden overflow-x-auto">
            <table className="w-full min-w-[560px] border-collapse">
              <thead>
                <tr className="border-b border-border bg-surface-2/40">
                  <th className="px-3 py-2 text-left text-[9px] font-bold uppercase tracking-wide text-muted">Symbol</th>
                  <th className="px-3 py-2 text-left text-[9px] font-bold uppercase tracking-wide text-muted">Pattern</th>
                  <th className="px-3 py-2 text-right text-[9px] font-bold uppercase tracking-wide text-muted">LTP</th>
                  <th className="px-3 py-2 text-right text-[9px] font-bold uppercase tracking-wide text-muted">Chg%</th>
                  <th className="px-3 py-2 text-left text-[9px] font-bold uppercase tracking-wide text-muted">Sector</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((r) => (
                  <tr key={r.symbol} className="border-b border-border/50 transition-colors hover:bg-surface-2/60">
                    <td className="px-3 py-1.5 text-[11px]">
                      <span className="font-bold text-foreground">{r.symbol}</span>
                      {r.name ? <span className="block max-w-[180px] truncate text-[8px] text-muted">{r.name}</span> : null}
                    </td>
                    <td className="px-3 py-1.5">
                      <span className="flex flex-wrap gap-1">
                        {r.patterns.map((p, i) => (
                          <span key={p} className={`inline-block rounded px-1.5 py-0.5 text-[8px] font-bold ${toneCls(r.tones[i] ?? "neutral")}`}>
                            {p}
                          </span>
                        ))}
                      </span>
                    </td>
                    <td className="px-3 py-1.5 text-right text-[11px] font-bold tabular-nums text-foreground">{num(r.ltp)}</td>
                    <td
                      className={`px-3 py-1.5 text-right text-[11px] font-bold tabular-nums ${
                        r.changePct == null ? "text-muted" : r.changePct >= 0 ? "text-up" : "text-down"
                      }`}
                    >
                      {r.changePct == null ? "—" : `${r.changePct >= 0 ? "+" : ""}${num(r.changePct)}%`}
                    </td>
                    <td className="max-w-[120px] truncate px-3 py-1.5 text-[9px] text-muted">{r.sector ?? "—"}</td>
                  </tr>
                ))}
                {!visible.length && (
                  <tr>
                    <td colSpan={5} className="px-3 py-6 text-center text-[11px] text-muted">
                      No stocks match this filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {filtered.length > showCount && (
            <div className="flex justify-center border-t border-border px-3 py-2.5">
              <button
                onClick={() => setShowCount((c) => c + 5)}
                className="rounded-md border border-border px-3 py-1.5 text-[11px] font-semibold text-foreground transition-colors hover:border-primary hover:bg-surface-2"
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
