"use client";

import Link from "next/link";
import { use, useEffect, useMemo, useState } from "react";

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
  error?: string;
};

const num = (n: number | undefined) =>
  n == null || !Number.isFinite(n)
    ? "—"
    : n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function ChartLink({ symbol }: { symbol: string }) {
  return (
    <Link
      href={`/chart?symbol=${encodeURIComponent(symbol)}&resolution=1D`}
      title={`Open ${symbol} technical chart`}
      aria-label={`Open ${symbol} technical chart`}
      className="grid h-6 w-6 place-items-center rounded border border-border text-muted transition-colors hover:border-primary hover:text-foreground"
    >
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3 3v18h18" />
        <path d="M7 15l4-5 3 3 4-6" />
      </svg>
    </Link>
  );
}

export default function IndicatorListPage({
  params,
}: {
  params: Promise<{ indicator: string; dir: string }>;
}) {
  const { indicator, dir } = use(params);
  const id = decodeURIComponent(indicator).toLowerCase();
  const side = decodeURIComponent(dir).toLowerCase() === "sell" ? "sell" : "buy";

  const [data, setData] = useState<Resp | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [retry, setRetry] = useState(0);

  // Restore last good payload immediately so refresh never blanks the list.
  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem("indicator-list-cache");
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
        const res = await fetch("/api/indicator-scan", { signal: ctrl.signal });
        const j = (await res.json()) as Resp;
        if (!alive) return;
        if (!res.ok || j.s === "error") throw new Error(j.error ?? `HTTP ${res.status}`);
        setData(j);
        try { window.sessionStorage.setItem("indicator-list-cache", JSON.stringify(j)); } catch { /* ignore */ }
      } catch (e) {
        if (!alive || (e as Error)?.name === "AbortError") return;
        setErr("Could not load this list. Tap Retry.");
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
      ctrl.abort();
    };
  }, [retry]);

  const row = data?.indicators?.find((r) => r.id === id) ?? null;
  const all = data?.lists?.[`${id}|${side}`] ?? [];
  const list = useMemo(() => {
    const q = query.trim().toUpperCase();
    return q ? all.filter((s) => s.includes(q)) : all;
  }, [all, query]);
  const count = side === "buy" ? row?.buy ?? 0 : row?.sell ?? 0;

  return (
    <div className="mx-auto w-full max-w-[1000px] space-y-3 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Link
          href="/signals/performance"
          className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface-2 px-2.5 py-1.5 text-[11px] font-bold text-foreground hover:border-[#d4af37]/60"
        >
          ← Back
        </Link>
        <div className="min-w-0">
          <h1 className="truncate text-base font-extrabold text-foreground">
            {row?.name ?? id.toUpperCase()} — {side === "buy" ? "BUY" : "SELL"} STOCKS
          </h1>
          <p className="text-[11px] text-muted">
            {side === "buy" ? row?.buyRule : row?.sellRule} · daily (1D) confirmed candles
            {data?.asOf ? ` · Last ${data.asOf}` : ""}
          </p>
        </div>
      </div>

      {err && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-[11px] text-down">
          {err}
          <button
            onClick={() => setRetry((v) => v + 1)}
            className="rounded border border-border px-2 py-0.5 text-[10px] font-semibold text-foreground hover:bg-surface-2"
          >
            Retry
          </button>
        </div>
      )}

      <section className="rounded-xl border border-border bg-surface">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2">
          <span className="text-[11px] font-bold text-foreground">
            {data?.s === "ok" ? `${count} stocks` : "—"}
            {query.trim() ? ` · ${list.length} shown` : ""}
          </span>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value.toUpperCase())}
            placeholder="Search symbol…"
            aria-label="Search symbol"
            className="h-8 w-full rounded-md border border-border bg-background px-2 text-[11px] outline-none focus:border-primary sm:w-[200px]"
          />
        </div>

        {loading && !data && <p className="px-3 py-6 text-center text-xs text-muted">Loading…</p>}
        {data?.s === "pending" && (
          <p className="px-3 py-6 text-center text-[11px] text-muted">No stored daily candles yet.</p>
        )}

        {data && (
          <div>
            <table className="w-full border-collapse">
              <thead>
                <tr className="border-b border-border bg-surface-2/40">
                  <th className="px-2 py-1.5 text-left text-[9px] font-bold uppercase tracking-wide text-muted">Stock</th>
                  <th className="px-2 py-1.5 text-right text-[9px] font-bold uppercase tracking-wide text-muted">LTP</th>
                  <th className="w-10 px-1 py-1.5 text-center text-[9px] font-bold uppercase tracking-wide text-muted">Chart</th>
                </tr>
              </thead>
              <tbody>
                {list.map((s) => (
                  <tr key={s} className="border-b border-border/50 hover:bg-surface-2/60">
                    <td className="px-2 py-0.5 text-[11px] font-bold text-foreground">{s}</td>
                    <td className="px-2 py-0.5 text-right text-[11px] tabular-nums text-foreground">{num(data.ltp?.[s])}</td>
                    <td className="px-1 py-0.5 text-center">
                      <ChartLink symbol={s} />
                    </td>
                  </tr>
                ))}
                {!list.length && (
                  <tr>
                    <td colSpan={3} className="px-2 py-6 text-center text-[11px] text-muted">
                      No stocks match this condition on this snapshot.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
        <p className="border-t border-border px-3 py-1.5 text-[9px] text-muted">
          Count and list come from the same calculation snapshot. Chart opens the technical chart on daily (1D).
        </p>
      </section>
    </div>
  );
}
