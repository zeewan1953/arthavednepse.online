"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMarketStream } from "@/lib/useMarketStream";

type IndicRow = {
  id: string;
  name: string;
  group: string;
  buyRule: string;
  sellRule: string;
  buy: number;
  sell: number;
  neutral: number;
  insufficient: number;
};

type Resp = {
  s: "ok" | "pending" | "error";
  asOf: string | null;
  scanned?: number;
  indicators?: IndicRow[];
  ltp?: Record<string, number>;
  lists?: Record<string, string[]>;
  message?: string;
  error?: string;
};

type SortKey = "name" | "buy" | "sell";
type Sort = { key: SortKey; desc: boolean };

const SORT_KEY = "indicator-sort";

function loadSort(): Sort {
  if (typeof window === "undefined") return { key: "buy", desc: true };
  try {
    const raw = window.sessionStorage.getItem(SORT_KEY);
    if (raw) {
      const j = JSON.parse(raw) as Sort;
      if (j && (j.key === "name" || j.key === "buy" || j.key === "sell")) return { key: j.key, desc: !!j.desc };
    }
  } catch {
    /* ignore */
  }
  return { key: "buy", desc: true };
}

export default function IndicatorDashboard() {
  const [data, setData] = useState<Resp | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [sort, setSort] = useState<Sort>(loadSort);
  const [retry, setRetry] = useState(0);
  const [visible, setVisible] = useState(10);

  const load = useCallback(async (signal?: AbortSignal, background = false) => {
    if (!background) setLoading(true);
    setErr(null);
    try {
      const res = await fetch("/api/indicator-scan", { signal });
      const j = (await res.json()) as Resp;
      if (signal?.aborted) return;
      if (!res.ok || j.s === "error") throw new Error(j.error ?? `HTTP ${res.status}`);
      setData(j);
      try { window.sessionStorage.setItem("indicator-scan-cache", JSON.stringify(j)); } catch { /* ignore */ }
    } catch (e) {
      if ((e as Error)?.name === "AbortError") return;
      if (!background) setErr("Could not load indicator data. Tap Retry.");
    } finally {
      if (!background) setLoading(false);
    }
  }, []);

  // Restore the last good payload immediately so a remount/refresh never
  // shows an empty loading state.
  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem("indicator-scan-cache");
      if (raw) {
        const j = JSON.parse(raw) as Resp;
        if (j && (j.s === "ok" || j.s === "pending")) { setData(j); setLoading(false); }
      }
    } catch { /* ignore */ }
  }, []);
  useEffect(() => {
    const ctrl = new AbortController();
    load(ctrl.signal, false);
    return () => ctrl.abort();
  }, [retry, load]);

  // Auto-refresh from the shared market stream (single socket). Throttled so
  // the heavy scan does not run on every tick.
  const stream = useMarketStream(null);
  const lastRefresh = useRef(0);
  const maybeRefresh = useCallback(() => {
    const now = Date.now();
    if (now - lastRefresh.current < 60_000) return;
    lastRefresh.current = now;
    load(undefined, true);
  }, [load]);
  useEffect(() => {
    if (stream.lastMessageAt) maybeRefresh();
  }, [stream.lastMessageAt, maybeRefresh]);
  useEffect(() => {
    // Slow fallback poll so DB updates (new sessions) are picked up even when
    // the market stream is quiet. Reuses the existing scan API.
    const poll = setInterval(() => maybeRefresh(), 300_000);
    return () => clearInterval(poll);
  }, [maybeRefresh]);

  useEffect(() => {
    try {
      window.sessionStorage.setItem(SORT_KEY, JSON.stringify(sort));
    } catch {
      /* ignore */
    }
  }, [sort]);

  const rows = useMemo(() => {
    const list = [...(data?.indicators ?? [])];
    list.sort((a, b) => {
      if (sort.key === "name") return sort.desc ? b.name.localeCompare(a.name) : a.name.localeCompare(b.name);
      const av = sort.key === "buy" ? a.buy : a.sell;
      const bv = sort.key === "buy" ? b.buy : b.sell;
      return sort.desc ? bv - av : av - bv;
    });
    return list;
  }, [data, sort]);

  // Keep the visible count in range when the data changes.
  useEffect(() => {
    setVisible((v) => Math.min(Math.max(v, 10), Math.max(10, rows.length)));
  }, [rows.length]);

  const toggleSort = (key: SortKey) =>
    setSort((s) => (s.key === key ? { key, desc: !s.desc } : { key, desc: key !== "name" }));

  const sortArrow = (key: SortKey) => (sort.key === key ? (sort.desc ? " ▼" : " ▲") : "");

  return (
    <section id="indicators" aria-label="Indicator Dashboard" className="rounded-2xl border border-border bg-surface shadow-sm overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3 bg-gradient-to-r from-[#EAF1FF] to-transparent">
        <h2 className="text-[13px] font-bold text-foreground">Indicator Dashboard</h2>
        <div className="flex items-center gap-1.5 text-[10px] tabular-nums text-muted">
          <span className="rounded border border-border px-1.5 py-0.5">
            {data?.asOf ? `Last ${data.asOf}` : "Latest"}
          </span>
          {data?.scanned != null && <span className="rounded border border-border px-1.5 py-0.5">{data.scanned} scanned</span>}
          <span className="rounded border border-border px-1.5 py-0.5">Daily 1D</span>
        </div>
      </div>

      {err && (
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2 text-[11px] text-down">
          {err}
          <button
            onClick={() => setRetry((v) => v + 1)}
            className="rounded border border-border px-2 py-0.5 text-[10px] font-semibold text-foreground hover:bg-surface-2"
          >
            Retry
          </button>
        </div>
      )}

      {loading && !data && <p className="px-3 py-6 text-center text-xs text-muted">Loading indicators…</p>}
      {data?.s === "pending" && (
        <p className="px-3 py-6 text-center text-[11px] text-muted">{data.message ?? "No stored daily candles yet."}</p>
      )}

      {data?.s === "ok" && (
        <div>
          <table className="w-full border-collapse">
            <thead>
              <tr className="border-b border-border bg-surface-2/40">
                <th
                  onClick={() => toggleSort("name")}
                  className="cursor-pointer px-2 py-1.5 text-left text-[9px] font-bold uppercase tracking-wide text-muted select-none"
                >
                  Indicator{sortArrow("name")}
                </th>
                <th
                  onClick={() => toggleSort("buy")}
                  className="w-14 cursor-pointer px-2 py-1.5 text-right text-[9px] font-bold uppercase tracking-wide text-up select-none"
                >
                  Buy{sortArrow("buy")}
                </th>
                <th
                  onClick={() => toggleSort("sell")}
                  className="w-14 cursor-pointer px-2 py-1.5 text-right text-[9px] font-bold uppercase tracking-wide text-down select-none"
                >
                  Sell{sortArrow("sell")}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, visible).map((r) => (
                <tr key={r.id} className="border-b border-border/50 hover:bg-surface-2/60">
                  <td className="px-2 py-1">
                    <Link
                      href={`/signals/${encodeURIComponent(r.id)}/buy`}
                      className="block text-[11px] font-semibold leading-tight text-foreground hover:underline"
                      title={`${r.buyRule} / ${r.sellRule}`}
                    >
                      {r.name}
                    </Link>
                    {r.insufficient > 0 && (
                      <span className="block text-[8px] leading-tight text-muted">{r.insufficient} without enough history</span>
                    )}
                  </td>
                  <td className="px-2 py-1 text-right">
                    {r.buy ? (
                      <Link
                        href={`/signals/${encodeURIComponent(r.id)}/buy`}
                        aria-label={`${r.name} buy stocks`}
                        className="inline-block rounded px-1.5 py-0.5 text-[11px] font-bold tabular-nums text-up hover:bg-up-bg"
                      >
                        {r.buy}
                      </Link>
                    ) : (
                      <span className="text-[11px] text-muted">—</span>
                    )}
                  </td>
                  <td className="px-2 py-1 text-right">
                    {r.sell ? (
                      <Link
                        href={`/signals/${encodeURIComponent(r.id)}/sell`}
                        aria-label={`${r.name} sell stocks`}
                        className="inline-block rounded px-1.5 py-0.5 text-[11px] font-bold tabular-nums text-down hover:bg-down-bg"
                      >
                        {r.sell}
                      </Link>
                    ) : (
                      <span className="text-[11px] text-muted">—</span>
                    )}
                  </td>
                </tr>
              ))}
              {!rows.length && (
                <tr>
                  <td colSpan={3} className="px-2 py-6 text-center text-[11px] text-muted">
                    No indicators available.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          {visible < rows.length && (
            <div className="border-t border-border px-2.5 py-1.5">
              <button
                type="button"
                onClick={() => setVisible((v) => Math.min(v + 10, rows.length))}
                className="rounded border border-border px-2.5 py-1 text-[10px] font-semibold text-foreground hover:bg-surface-2"
              >
                See more ({rows.length - visible} more)
              </button>
            </div>
          )}
          {visible > 10 && (
            <div className="px-2.5 pb-1.5">
              <button
                type="button"
                onClick={() => setVisible(10)}
                className="text-[9px] font-semibold text-muted hover:text-foreground"
              >
                Show less
              </button>
            </div>
          )}
          <p className="border-t border-border px-2.5 py-1.5 text-[9px] text-muted">
            BUY and SELL use separate rules on confirmed daily candles. Tap a count to open the full stock list.
          </p>
        </div>
      )}
    </section>
  );
}
