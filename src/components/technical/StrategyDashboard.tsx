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
  stale?: number;
  strategies?: StratRow[];
  message?: string;
  error?: string;
};

const ACCENTS = ["#3478F6", "#16A36A", "#8565CC", "#E6A13A", "#D66B7D", "#4D9B91", "#278BCB", "#087A37", "#C2410C", "#0891B2"];

function pct(part: number, total: number) {
  if (!total) return 0;
  return Math.max(0, Math.min(100, (part / total) * 100));
}

function Skeleton() {
  return (
    <div className="grid grid-cols-1 gap-2.5 p-3 sm:grid-cols-2 lg:grid-cols-3">
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="animate-pulse rounded-xl border border-border bg-surface p-3">
          <div className="mb-2 h-3 w-2/3 rounded bg-surface-2" />
          <div className="mb-3 h-2 w-1/2 rounded bg-surface-2" />
          <div className="mb-2 h-8 rounded bg-surface-2" />
          <div className="h-2.5 w-full rounded-full bg-surface-2" />
        </div>
      ))}
    </div>
  );
}

function StrategyCard({ r, index, total }: { r: StratRow; index: number; total: number }) {
  const accent = ACCENTS[index % ACCENTS.length];
  const sum = r.buy + r.sell + r.neutral + r.insufficient || total || 1;
  return (
    <div
      className="group relative overflow-hidden rounded-xl border border-border bg-surface p-3 transition-all duration-300 hover:-translate-y-0.5 hover:shadow-lg"
      style={{ animation: `sfFadeUp .35s ease both`, animationDelay: `${Math.min(index * 35, 350)}ms` }}
    >
      <span className="absolute left-0 top-0 h-full w-1" style={{ backgroundColor: accent }} />
      <div className="mb-2 flex items-start justify-between gap-2 pl-1.5">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span
              className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[9px] font-bold text-white"
              style={{ backgroundColor: accent }}
            >
              {String(index + 1).padStart(2, "0")}
            </span>
            <span className="truncate text-[12px] font-bold text-foreground">{r.name}</span>
          </div>
          <span className="mt-0.5 block truncate text-[9px] text-muted" title={r.indicators}>{r.indicators}</span>
        </div>
      </div>

      <div className="mb-2 grid grid-cols-2 gap-1.5 pl-1.5">
        <Link
          href={`/strategies/${encodeURIComponent(r.id)}/buy`}
          aria-label={`${r.name} buy stocks`}
          className={`rounded-lg border px-2 py-1.5 text-center transition ${r.buy ? "border-emerald-200 bg-emerald-50 hover:border-emerald-400" : "border-border bg-surface-2/60"}`}
        >
          <div className="text-[8px] font-bold uppercase tracking-wide text-emerald-700">Buy</div>
          <div className={`text-[16px] font-extrabold tabular-nums ${r.buy ? "text-emerald-700" : "text-muted"}`}>{r.buy}</div>
        </Link>
        <Link
          href={`/strategies/${encodeURIComponent(r.id)}/sell`}
          aria-label={`${r.name} sell stocks`}
          className={`rounded-lg border px-2 py-1.5 text-center transition ${r.sell ? "border-red-200 bg-red-50 hover:border-red-400" : "border-border bg-surface-2/60"}`}
        >
          <div className="text-[8px] font-bold uppercase tracking-wide text-red-700">Sell</div>
          <div className={`text-[16px] font-extrabold tabular-nums ${r.sell ? "text-red-700" : "text-muted"}`}>{r.sell}</div>
        </Link>
      </div>

      <div className="pl-1.5">
        <div className="flex h-2 w-full overflow-hidden rounded-full bg-surface-2">
          <div className="bg-emerald-500 transition-all duration-500" style={{ width: `${pct(r.buy, sum)}%` }} />
          <div className="bg-red-400 transition-all duration-500" style={{ width: `${pct(r.sell, sum)}%` }} />
          <div className="bg-slate-300 transition-all duration-500" style={{ width: `${pct(r.neutral, sum)}%` }} />
          <div className="bg-amber-300 transition-all duration-500" style={{ width: `${pct(r.insufficient, sum)}%` }} />
        </div>
        <div className="mt-1 flex items-center justify-between text-[8px] text-muted">
          <span title={r.buyRule}>Neutral {r.neutral}</span>
          <span title={r.sellRule}>Insufficient {r.insufficient}</span>
        </div>
      </div>
    </div>
  );
}

function StrategyDashboard() {
  const [data, setData] = useState<Resp | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);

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
        const text = await res.text();
        let j: Resp;
        try { j = JSON.parse(text) as Resp; } catch { throw new Error("Server returned an invalid response."); }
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
  const totals = useMemo(() => {
    return rows.reduce(
      (a, r) => ({ buy: a.buy + r.buy, sell: a.sell + r.sell, neutral: a.neutral + r.neutral }),
      { buy: 0, sell: 0, neutral: 0 },
    );
  }, [rows]);

  return (
    <section id="strategies" aria-label="Strategy Dashboard" className="overflow-hidden rounded-2xl border border-border bg-surface">
      <style>{`@keyframes sfFadeUp{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:translateY(0)}}`}</style>

      <div className="border-b border-border bg-gradient-to-r from-[#EEF3FF] via-white to-[#F4FBF7] px-3 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[15px] font-extrabold text-foreground">Trade your strategy</h2>
            <p className="text-[10px] text-muted">Daily 1D candles · independent buy/sell rules</p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-[10px] tabular-nums text-muted">
            <span className="rounded-full border border-border bg-white px-2 py-0.5">{data?.asOf ? `Last ${data.asOf}` : "Latest"}</span>
            {data?.scanned != null && <span className="rounded-full border border-border bg-white px-2 py-0.5">{data.scanned} scanned</span>}
            {data?.excluded ? (
              <span className="rounded-full border border-border bg-white px-2 py-0.5" title="Promoter shares, preference shares, debentures and mutual funds are not in trade signals.">
                {data.excluded} filtered
              </span>
            ) : null}
            {data?.stale ? (
              <span className="rounded-full border border-border bg-white px-2 py-0.5" title="Stocks with older stored candles are left out.">
                {data.stale} stale
              </span>
            ) : null}
            <span className="rounded-full border border-border bg-white px-2 py-0.5">Daily 1D</span>
          </div>
        </div>

        {data?.s === "ok" && (
          <div className="mt-2.5 grid grid-cols-3 gap-1.5">
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1.5">
              <div className="text-[8px] font-bold uppercase text-emerald-700">Buy Signals</div>
              <div className="text-[16px] font-extrabold tabular-nums text-emerald-700">{totals.buy}</div>
            </div>
            <div className="rounded-lg border border-red-200 bg-red-50 px-2 py-1.5">
              <div className="text-[8px] font-bold uppercase text-red-700">Sell Signals</div>
              <div className="text-[16px] font-extrabold tabular-nums text-red-700">{totals.sell}</div>
            </div>
            <div className="rounded-lg border border-border bg-white px-2 py-1.5">
              <div className="text-[8px] font-bold uppercase text-muted">Strategies</div>
              <div className="text-[16px] font-extrabold tabular-nums text-foreground">{rows.length}</div>
            </div>
          </div>
        )}
      </div>

      {err && (
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2 text-[11px] text-down">
          {err}
          <button onClick={() => setRetry((v) => v + 1)} className="rounded border border-border px-2 py-0.5 text-[10px] font-semibold text-foreground hover:bg-surface-2">
            Retry
          </button>
        </div>
      )}

      {loading && !data && <Skeleton />}
      {data?.s === "pending" && (
        <p className="px-3 py-6 text-center text-[11px] text-muted">{data.message ?? "No stored daily candles yet."}</p>
      )}

      {data?.s === "ok" && (
        <>
          {rows.length ? (
            <div className="grid grid-cols-1 gap-2.5 p-3 sm:grid-cols-2 lg:grid-cols-3">
              {rows.map((r, i) => (
                <StrategyCard key={r.id} r={r} index={i} total={data.scanned ?? 0} />
              ))}
            </div>
          ) : (
            <p className="px-3 py-6 text-center text-[11px] text-muted">No strategies available.</p>
          )}
          <p className="border-t border-border px-3 py-2 text-[9px] text-muted">
            Buy and Sell use independent rules on confirmed daily candles. Tap a count to open the full stock list. Neutral = no signal, Insufficient = not enough history.
          </p>
        </>
      )}
    </section>
  );
}

export default memo(StrategyDashboard);
