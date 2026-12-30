"use client";

/**
 * Relative Strength — every stock vs the NEPSE index.
 *
 * Mirrors the layout of the public ShareHub relative-strength page
 * (Stock | Rank | RS Rating | RS Score | 5d Δ | Category | Close |
 * Day % | Beat NEPSE 3M | 6M | 9M | 12M | Sector) but every number is
 * computed by our API (/api/relative-strength) from our own stored
 * daily bars. "Beat NEPSE" = stock return minus index return over the
 * same window. Missing windows show "—", never a guessed value.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { isNepseRegularSession } from "@/lib/market-hours";

const RS_CACHE_KEY = "ax-rs-cache-v2";
const RS_CACHE_MAX_AGE = 5 * 60_000; // auto-refresh every 5 minutes
type CachedRs = { at: number; data: RsResp };

type RsRow = {
  symbol: string;
  company_name: string;
  sector: string | null;
  close: number | null;
  dayPct: number | null;
  rank: number;
  rsScore: number;
  rsRating: string;
  rsDelta5d: number | null;
  category: string;
  beat3m: number | null;
  beat6m: number | null;
  beat9m: number | null;
  beat12m: number | null;
  tradeDate: string;
};

type RsResp = {
  success: boolean;
  asOf: string | null;
  indexAsOf: string | null;
  indexClose: number | null;
  universe: number;
  count: number;
  windowCounts: Record<string, number>;
  notes: string[];
  data: RsRow[];
  source: string;
};

type SortKey = "rank" | "score" | "delta" | "close" | "day" | "b3" | "b6" | "b9" | "b12";
type FilterKey = "all" | "leader" | "outperform" | "inline" | "weak";

const PAGE_SIZE = 50;
const MDASH = "—";

function fmtPct(n: number | null | undefined): string {
  if (n == null || Number.isNaN(n)) return MDASH;
  return `${n > 0 ? "+" : ""}${n.toFixed(1)}%`;
}
function fmtNum(n: number | null | undefined, dp = 0): string {
  if (n == null || Number.isNaN(n)) return MDASH;
  return n.toLocaleString("en-IN", { minimumFractionDigits: dp, maximumFractionDigits: dp });
}
function fmtDelta(n: number | null | undefined): string {
  if (n == null || Number.isNaN(n)) return MDASH;
  return `${n > 0 ? "+" : ""}${n.toFixed(1)}`;
}
function pctCls(n: number | null | undefined): string {
  if (n == null || n === 0) return "text-muted";
  return n > 0 ? "text-up font-semibold" : "text-down font-semibold";
}
function ratingBadge(r: string): string {
  switch (r) {
    case "Leader": return "bg-up-bg text-up";
    case "Strong": return "bg-up-bg text-up";
    case "Neutral": return "bg-surface-hover text-muted";
    case "Weak": return "bg-down-bg text-down";
    default: return "bg-down-bg text-down";
  }
}
function scoreBar(score: number): string {
  const w = Math.max(0, Math.min(100, score));
  const color = score >= 75 ? "bg-up" : score >= 50 ? "bg-primary" : score >= 25 ? "bg-warning" : "bg-down";
  return (
    `<span class="inline-block align-middle h-1.5 rounded-full ${color}" style="width:${w * 0.6}px"></span>`
  );
}

export default function RelativeStrengthPage() {
  const [resp, setResp] = useState<RsResp | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<FilterKey>("all");
  const [sort, setSort] = useState<SortKey>("rank");
  const [sector, setSector] = useState<string>("all");
  const [page, setPage] = useState(0);

  const load = useCallback(async (silent = false) => {
    if (!silent) { setLoading(true); setError(null); }
    try {
      const r = await fetch("/api/relative-strength", { cache: "no-store" });
      const d = (await r.json()) as RsResp;
      if (!r.ok || !d.success) throw new Error((d as any)?.error || `HTTP ${r.status}`);
      setResp(d);
      setError(null);
      try { localStorage.setItem(RS_CACHE_KEY, JSON.stringify({ at: Date.now(), data: d })); } catch { /* quota */ }
    } catch (e) {
      // Keep the last valid data on screen; only show an error if we have none.
      let hasCached = false;
      try { hasCached = Boolean(localStorage.getItem(RS_CACHE_KEY)); } catch { /* ignore */ }
      if (!hasCached) setError((e as Error)?.message ?? "Load failed");
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    // 1) Show cached data instantly.
    let hadCache = false;
    try {
      const raw = localStorage.getItem(RS_CACHE_KEY);
      const c = raw ? (JSON.parse(raw) as CachedRs) : null;
      if (c?.data?.success && Array.isArray(c.data.data) && c.data.data.length) {
        setResp(c.data);
        setLoading(false);
        hadCache = true;
      }
    } catch { /* corrupt cache -> ignore */ }
    // 2) Always fetch fresh data on mount (background if cached).
    load(hadCache);
  }, [load]);

  // Auto-refresh periodically, even outside market hours, so a tab left open
  // does not keep showing stale bars. Faster while the market is open.
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      load(true);
    }, isNepseRegularSession() ? RS_CACHE_MAX_AGE : RS_CACHE_MAX_AGE * 2);
    return () => clearInterval(id);
  }, [load]);

  const sectors = useMemo(() => {
    const s = new Set<string>();
    for (const r of resp?.data ?? []) if (r.sector) s.add(r.sector);
    return [...s].sort();
  }, [resp]);

  const filtered = useMemo(() => {
    let rows = resp?.data ?? [];
    if (filter === "leader") rows = rows.filter((r) => r.rsScore >= 90);
    else if (filter === "outperform") rows = rows.filter((r) => r.rsScore >= 75);
    else if (filter === "inline") rows = rows.filter((r) => r.rsScore >= 50 && r.rsScore < 75);
    else if (filter === "weak") rows = rows.filter((r) => r.rsScore < 50);
    if (sector !== "all") rows = rows.filter((r) => r.sector === sector);
    const q = query.trim().toLowerCase();
    if (q) rows = rows.filter((r) => r.symbol.toLowerCase().includes(q) || r.company_name.toLowerCase().includes(q));

    const num = (v: number | null | undefined) => v ?? -Infinity;
    const by: Record<SortKey, (a: RsRow, b: RsRow) => number> = {
      rank: (a, b) => a.rank - b.rank,
      score: (a, b) => num(b.rsScore) - num(a.rsScore) || a.rank - b.rank,
      delta: (a, b) => num(b.rsDelta5d) - num(a.rsDelta5d) || a.rank - b.rank,
      close: (a, b) => num(b.close) - num(a.close) || a.rank - b.rank,
      day: (a, b) => num(b.dayPct) - num(a.dayPct) || a.rank - b.rank,
      b3: (a, b) => num(b.beat3m) - num(a.beat3m) || a.rank - b.rank,
      b6: (a, b) => num(b.beat6m) - num(a.beat6m) || a.rank - b.rank,
      b9: (a, b) => num(b.beat9m) - num(a.beat9m) || a.rank - b.rank,
      b12: (a, b) => num(b.beat12m) - num(a.beat12m) || a.rank - b.rank,
    };
    return [...rows].sort(by[sort]);
  }, [resp, filter, sector, query, sort]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const visible = filtered.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  const leaders = useMemo(() => (resp?.data ?? []).filter((r) => r.rsScore >= 90).length, [resp]);

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1200px] px-3">
      {/* Header card */}
      <div className="mb-3 overflow-hidden rounded-xl border border-border bg-surface shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-3 pt-3">
          <div className="min-w-0">
            <h1 className="text-base font-bold text-foreground">
              ARTHAVED NEPSE <span className="text-[11px] font-normal text-muted">· Relative Strength</span>
            </h1>
            <p className="mt-0.5 text-[11px] text-muted">
              Stock vs NEPSE index — who is outperforming, who is lagging (stock return minus index return)
            </p>
          </div>
          <div className="shrink-0 text-[10px] text-muted">
            {resp?.indexClose != null ? (
              <span className="tabular-nums">NEPSE {fmtNum(resp.indexClose, 1)}{resp.indexAsOf ? ` · ${resp.indexAsOf}` : ""}</span>
            ) : null}
          </div>
        </div>

        <div className="mx-3 mt-3 flex items-start gap-2 rounded-lg border border-border bg-surface-2 px-3 py-2">
          <div className="min-w-0 flex-1 text-[11px] leading-snug text-foreground/80">
            <span className="font-semibold text-foreground">Beat NEPSE</span> = stock return − index return over the same window.
            {" "}RS Score 0–100 = percentile rank of the average beat of 3M and 6M (highest trend gets 100).{" "}
            {resp?.asOf ? <span>Bars as of <b>{resp.asOf}</b>. </span> : null}
            {resp ? <span>{resp.count} ranked stocks · {leaders} leaders (90+).</span> : null}
            {" "}<span className="text-muted">Windows with too little history show {MDASH}.</span>
          </div>
        </div>

        {/* Controls */}
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border/60 bg-surface-2/50 px-3 py-2">
          <input
            type="text"
            value={query}
            onChange={(e) => { setQuery(e.target.value); setPage(0); }}
            placeholder="Search symbol or company..."
            className="h-7 w-44 rounded border border-border bg-background px-2 text-[10px] outline-none focus:border-primary"
          />
          <button
            onClick={() => load()}
            className="h-7 rounded border border-border bg-surface px-2 text-[10px] font-semibold hover:bg-surface-2"
            title="Refresh relative strength data"
          >
            ↻ Refresh
          </button>
          <select
            value={sector}
            onChange={(e) => { setSector(e.target.value); setPage(0); }}
            className="h-7 rounded border border-border bg-background px-1.5 text-[10px] outline-none focus:border-primary"
            aria-label="Sector"
          >
            <option value="all">All sectors</option>
            {sectors.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <div className="scrollbar-hide flex min-w-0 items-center gap-1 overflow-x-auto">
            {([
              ["all", "All"],
              ["leader", "Leaders 90+"],
              ["outperform", "Strong 75+"],
              ["inline", "Neutral 50–74"],
              ["weak", "Weak <50"],
            ] as Array<[FilterKey, string]>).map(([k, label]) => (
              <button
                key={k}
                onClick={() => { setFilter(k); setPage(0); }}
                className={`whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${filter === k ? "bg-primary text-white" : "text-muted hover:bg-surface hover:text-foreground"}`}
              >
                {label}
              </button>
            ))}
          </div>

        </div>
      </div>

      {loading && (
        <div className="flex items-center justify-center py-16">
          <div className="h-6 w-6 animate-spin rounded-full border-2 border-border border-t-primary" />
          <span className="ml-3 text-sm text-muted">Loading relative strength...</span>
        </div>
      )}

      {!loading && error && (
        <div className="rounded-lg border border-down/40 bg-down-bg px-4 py-6 text-center">
          <div className="text-sm font-semibold text-down">Data load failed</div>
          <p className="mt-1 text-[11px] text-muted">{error}</p>
          <button onClick={() => load()} className="mt-3 rounded border border-border bg-surface px-3 py-1.5 text-[11px] font-semibold">
            Try again
          </button>
        </div>
      )}

      {!loading && !error && resp && resp.data.length === 0 && (
        <div className="rounded-lg border border-border bg-surface px-4 py-10 text-center">
          <div className="text-3xl mb-2">📊</div>
          <div className="text-sm text-muted">No ranked stocks yet.</div>
          <p className="mt-2 text-[11px] text-muted">
            {(resp.notes ?? []).join(" ") || "Daily bars are still being collected."}
          </p>
        </div>
      )}

      {!loading && !error && resp && resp.data.length > 0 && (
        <div>
          <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-muted">
            <span>{filtered.length} stocks</span>
            <span>
              Window coverage: 3M {resp.windowCounts?.["3m"] ?? MDASH} · 6M {resp.windowCounts?.["6m"] ?? MDASH} · 9M {resp.windowCounts?.["9m"] ?? MDASH} · 12M {resp.windowCounts?.["12m"] ?? MDASH}
            </span>
            <span className="ml-auto">{resp.asOf ? `Data: ${resp.asOf}` : ""}</span>
          </div>

          <div className="overflow-x-auto rounded-lg border border-border bg-surface">
            <table className="w-full min-w-[980px] border-collapse">
              <thead>
                <tr className="border-b border-border text-[10px] font-semibold uppercase tracking-wider text-muted">
                  <Th label="Stock" k="symbol" sort={sort} set={setSort} />
                  <Th label="Rank" k="rank" sort={sort} set={setSort} right />
                  <Th label="RS Rating" k="score" sort={sort} set={setSort} right />
                  <Th label="RS Score" k="score" sort={sort} set={setSort} right />
                  <Th label="5d Δ" k="delta" sort={sort} set={setSort} right />
                  <th className="px-2 py-2 text-left">Category</th>
                  <Th label="Close" k="close" sort={sort} set={setSort} right />
                  <Th label="Day %" k="day" sort={sort} set={setSort} right />
                  <Th label="3M" k="b3" sort={sort} set={setSort} right />
                  <Th label="6M" k="b6" sort={sort} set={setSort} right />
                  <Th label="9M" k="b9" sort={sort} set={setSort} right />
                  <Th label="12M" k="b12" sort={sort} set={setSort} right />
                  <th className="px-2 py-2 text-left">Sector</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((r) => (
                  <tr key={r.symbol} className="border-b border-border/50 text-xs hover:bg-surface-2/50 transition-colors">
                    <td className="px-2 py-1.5">
                      <Link href={`/chart?symbol=${encodeURIComponent(r.symbol)}`} className="font-bold text-foreground hover:text-primary">
                        {r.symbol}
                      </Link>
                      <span className="block max-w-[180px] truncate text-[9px] text-muted" title={r.company_name}>{r.company_name}</span>
                    </td>
                    <td className="px-2 py-1.5 text-right tabular-nums text-muted">{r.rank}</td>
                    <td className="px-2 py-1.5 text-right">
                      <span className={`inline-block rounded px-1.5 py-0.5 text-[9px] font-bold ${ratingBadge(r.rsRating)}`}>{r.rsRating}</span>
                    </td>
                    <td className="px-2 py-1.5 text-right tabular-nums font-bold text-foreground">
                      <span dangerouslySetInnerHTML={{ __html: scoreBar(r.rsScore) }} />{" "}
                      {fmtNum(r.rsScore, 1)}
                    </td>
                    <td className={`px-2 py-1.5 text-right tabular-nums ${pctCls(r.rsDelta5d)}`}>{fmtDelta(r.rsDelta5d)}</td>
                    <td className="px-2 py-1.5 text-[10px] text-foreground/80">{r.category}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums text-foreground">{fmtNum(r.close)}</td>
                    <td className={`px-2 py-1.5 text-right tabular-nums ${pctCls(r.dayPct)}`}>{fmtPct(r.dayPct)}</td>
                    <td className={`px-2 py-1.5 text-right tabular-nums ${pctCls(r.beat3m)}`}>{fmtPct(r.beat3m)}</td>
                    <td className={`px-2 py-1.5 text-right tabular-nums ${pctCls(r.beat6m)}`}>{fmtPct(r.beat6m)}</td>
                    <td className={`px-2 py-1.5 text-right tabular-nums ${pctCls(r.beat9m)}`}>{fmtPct(r.beat9m)}</td>
                    <td className={`px-2 py-1.5 text-right tabular-nums ${pctCls(r.beat12m)}`}>{fmtPct(r.beat12m)}</td>
                    <td className="px-2 py-1.5 text-[10px] text-muted">{r.sector ?? MDASH}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="mt-2 text-[10px] leading-snug text-muted">
            Beat NEPSE windows: 3M ≈ 63 sessions · 6M ≈ 126 · 9M ≈ 189 · 12M ≈ 252. RS Score = percentile rank of the average of the 3M and 6M beats. Only stocks traded on the latest date are ranked.
          </p>

          {filtered.length > PAGE_SIZE && (
            <div className="mt-3 flex items-center justify-between text-[11px] text-muted">
              <span className="tabular-nums">Page {safePage + 1} of {totalPages} · {filtered.length} stocks</span>
              <div className="flex items-center gap-1.5">
                <button onClick={() => setPage((p) => Math.max(0, p - 1))} disabled={safePage === 0}
                  className="rounded border border-border px-2 py-1 font-semibold hover:bg-surface-2 disabled:opacity-40">← Prev</button>
                <button onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))} disabled={safePage >= totalPages - 1}
                  className="rounded border border-border px-2 py-1 font-semibold hover:bg-surface-2 disabled:opacity-40">Next →</button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Th({ label, k, sort, set, right }: { label: string; k: SortKey | "symbol"; sort: SortKey; set: (s: SortKey) => void; right?: boolean }) {
  const active = sort === (k as SortKey);
  return (
    <th
      className={`px-2 py-2 ${right ? "text-right" : "text-left"} cursor-pointer select-none hover:text-foreground`}
      onClick={() => { if (k !== "symbol") set(k as SortKey); }}
    >
      {label} {active ? "▲" : ""}
    </th>
  );
}
