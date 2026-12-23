"use client";

import Link from "next/link";
import { memo, useEffect, useMemo, useState } from "react";

type StratRow = {
  id: string;
  name: string;
  indicators: string;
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
  excluded?: number;
  strategies?: StratRow[];
  message?: string;
  error?: string;
};

function StrategyDashboard() {
  const [data, setData] = useState<Resp | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);

  // Restore last good payload immediately.
  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem("strategy-scan-cache");
      if (raw) {
        const j = JSON.parse(raw) as Resp;
        if (j && (j.s === "ok" || j.s === "pending")) { setData(j); setLoading(false); }
      }
    } catch { /* ignore */ }
  }, []);
  useEffect(() => {
    let alive = true;
    const ctrl = new AbortController();
    setLoading((prev) => (data ? prev : true));
    setErr(null);
    (async () => {
      try {
        const res = await fetch("/api/strategy-scan", { signal: ctrl.signal });
        const j = (await res.json()) as Resp;
        if (!alive) return;
        if (!res.ok || j.s === "error") throw new Error(j.error ?? `HTTP ${res.status}`);
        setData(j);
        try { window.sessionStorage.setItem("strategy-scan-cache", JSON.stringify(j)); } catch { /* ignore */ }
      } catch (e) {
        if (!alive || (e as Error)?.name === "AbortError") return;
        setErr((prev) => (data ? prev : "Could not load strategy data. Tap Retry."));
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
      ctrl.abort();
    };
  }, [retry]);

  const rows = data?.strategies ?? [];

  return (
    <section id="strategies" aria-label="Strategy Dashboard" className="rounded-xl border border-border bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2.5">
        <h2 className="text-[13px] font-bold text-foreground">Trade your strategy</h2>
        <div className="flex items-center gap-1.5 text-[10px] tabular-nums text-muted">
          <span className="rounded border border-border px-1.5 py-0.5">
            {data?.asOf ? `Last ${data.asOf}` : "Latest"}
          </span>
          {data?.scanned != null && <span className="rounded border border-border px-1.5 py-0.5">{data.scanned} scanned</span>}
          {data?.excluded ? (
            <span
              className="rounded border border-border px-1.5 py-0.5"
              title="Promoter shares, preference shares, debentures and mutual funds are not in trade signals."
            >
              {data.excluded} filtered
            </span>
          ) : null}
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

      {loading && !data && <p className="px-3 py-6 text-center text-xs text-muted">Loading strategies…</p>}
      {data?.s === "pending" && (
        <p className="px-3 py-6 text-center text-[11px] text-muted">{data.message ?? "No stored daily candles yet."}</p>
      )}

      {data?.s === "ok" && (
        <div>
          <div className="divide-y divide-border/50">
            {rows.map((r, i) => (
              <div key={r.id} className="flex flex-wrap items-center gap-2 px-3 py-2 hover:bg-surface-2/60">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[9px] font-bold text-muted tabular-nums">{String(i + 1).padStart(2, "0")}.</span>
                    <span className="text-[11px] font-bold text-foreground">{r.name}</span>
                  </div>
                  <span className="block text-[9px] leading-tight text-muted">{r.indicators}</span>
                </div>
                <div className="flex items-center gap-2">
                  {r.buy ? (
                    <Link
                      href={`/strategies/${encodeURIComponent(r.id)}/buy`}
                      aria-label={`${r.name} buy stocks`}
                      className="inline-block rounded px-1.5 py-0.5 text-[11px] font-bold tabular-nums text-up hover:bg-up-bg"
                    >
                      BUY {r.buy}
                    </Link>
                  ) : (
                    <span className="text-[11px] text-muted">BUY —</span>
                  )}
                  {r.sell ? (
                    <Link
                      href={`/strategies/${encodeURIComponent(r.id)}/sell`}
                      aria-label={`${r.name} sell stocks`}
                      className="inline-block rounded px-1.5 py-0.5 text-[11px] font-bold tabular-nums text-down hover:bg-down-bg"
                    >
                      SELL {r.sell}
                    </Link>
                  ) : (
                    <span className="text-[11px] text-muted">SELL —</span>
                  )}
                </div>
              </div>
            ))}
            {!rows.length && (
              <p className="px-3 py-6 text-center text-[11px] text-muted">No strategies available.</p>
            )}
          </div>
          <p className="border-t border-border px-2.5 py-1.5 text-[9px] text-muted">
            BUY and SELL use independent rules on confirmed daily candles. Tap a count to open the full stock list.
          </p>
        </div>
      )}
    </section>
  );
}
export default memo(StrategyDashboard);
