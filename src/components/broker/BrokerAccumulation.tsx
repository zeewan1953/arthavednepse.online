"use client";
import { useEffect, useMemo, useState } from "react";
import { readCache, writeCache } from "@/lib/clientCache";
import Link from "next/link";

type Side = "accumulation" | "distribution";

type AccumRow = {
  symbol: string;
  brokerId: string;
  buyQty: number;
  buyAmt: number;
  avgBuyRate: number | null;
  sellQty: number;
  sellAmt: number;
  avgSellRate: number | null;
  netQty: number;
  netAmt: number;
  accumPct: number | null;
  distPct: number | null;
  turnoverAmt: number;
  ltp: number | null;
  changePct: number | null;
  stockTotalBuyQty: number;
  stockTotalSellQty: number;
};

type Resp = {
  s: "ok" | "pending" | "error";
  range?: string;
  fromDate?: string | null;
  toDate?: string | null;
  daysUsed?: number;
  accumulation?: AccumRow[];
  distribution?: AccumRow[];
  droppedInvalid?: number;
  accumulationCount?: number;
  distributionCount?: number;
  message?: string;
  error?: string;
};

const RANGES = [
  { key: "1D", label: "1 Day" },
  { key: "3D", label: "3 Days" },
  { key: "1W", label: "1 Week" },
  { key: "1M", label: "1 Month" },
  { key: "3M", label: "3 Months" },
] as const;

const num = (n: number | null | undefined, dp = 0) =>
  n == null || !Number.isFinite(n)
    ? "—"
    : n.toLocaleString("en-IN", { minimumFractionDigits: dp, maximumFractionDigits: dp });

const cr = (n: number | null | undefined) => {
  if (n == null || !Number.isFinite(n)) return "—";
  const a = Math.abs(n);
  if (a >= 1e7) return `${(n / 1e7).toFixed(2)} Cr`;
  if (a >= 1e5) return `${(n / 1e5).toFixed(1)} L`;
  return num(n);
};

function pctBar(pct: number | null, side: Side) {
  if (pct == null || !Number.isFinite(pct)) return "—";
  const w = Math.max(0, Math.min(100, pct));
  const color = side === "accumulation" ? "#00cc44" : "#e60000";
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="inline-block h-1.5 w-12 overflow-hidden rounded bg-surface-2">
        <span className="block h-full" style={{ width: `${w}%`, background: color }} />
      </span>
      <span className="font-bold">{num(pct, 1)}%</span>
    </span>
  );
}

export default function BrokerAccumulation({ compact = false }: { compact?: boolean }) {
  const [side, setSide] = useState<Side>("accumulation");
  const [range, setRange] = useState<(typeof RANGES)[number]["key"]>("1D");
  const cacheKey = `ba:acc:${range}`;
  const [data, setData] = useState<Resp | null>(() => readCache<Resp>(cacheKey));
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);
  const [query, setQuery] = useState("");
  const [brokerQuery, setBrokerQuery] = useState("");
  const [sortKey, setSortKey] = useState<"net" | "pct" | "turnover">("net");
  const [page, setPage] = useState(0);
  const PAGE_SIZE = 25;

  useEffect(() => {
    let alive = true;
    let ctrl: AbortController | null = null;
    const key = `ba:acc:${range}`;
    const cached = readCache<Resp>(key);
    if (cached) setData(cached);
    setLoading(true);
    setErr(null);
    (async () => {
      for (let attempt = 0; attempt < 3; attempt++) {
        if (!alive) return;
        ctrl = new AbortController();
        const timer = setTimeout(() => ctrl?.abort(), 30_000);
        try {
          const res = await fetch(`/api/broker-accumulation?range=${range}`, {
            cache: "no-store",
            signal: ctrl.signal,
          });
          clearTimeout(timer);
          const j = (await res.json()) as Resp;
          if (!alive) return;
          if (!res.ok || j.s === "error") throw new Error(j.error ?? `HTTP ${res.status}`);
          setData(j);
          writeCache(key, j);
          return;
        } catch {
          clearTimeout(timer);
          if (!alive) return;
          if (attempt < 2) {
            await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
            continue;
          }
          if (!cached) setErr("Could not load data. Check your connection and tap Retry.");
        }
      }
    })();
    return () => {
      alive = false;
      ctrl?.abort();
    };
  }, [range, retryTick]);

  const accumulation = data?.accumulation ?? [];
  const distribution = data?.distribution ?? [];
  const sourceRows = side === "accumulation" ? accumulation : distribution;

  const rows = useMemo(() => {
    const q = query.trim().toUpperCase();
    const bq = brokerQuery.trim();
    let out = sourceRows.filter((r) => {
      if (q && !r.symbol.includes(q)) return false;
      if (bq && r.brokerId !== bq) return false;
      return true;
    });
    out = [...out].sort((a, b) => {
      if (sortKey === "pct") {
        const pa = (side === "accumulation" ? a.accumPct : a.distPct) ?? -1;
        const pb = (side === "accumulation" ? b.accumPct : b.distPct) ?? -1;
        return pb - pa;
      }
      if (sortKey === "turnover") return b.turnoverAmt - a.turnoverAmt;
      return side === "accumulation" ? b.netQty - a.netQty : a.netQty - b.netQty;
    });
    return out;
  }, [sourceRows, side, query, brokerQuery, sortKey]);

  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const visible = rows.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  const rangeLabel =
    data?.fromDate && data?.toDate
      ? data.fromDate === data.toDate
        ? data.toDate
        : `${data.fromDate} → ${data.toDate}`
      : "";

  const th = "px-2 py-2 text-left text-[10px] font-bold uppercase tracking-wide text-muted whitespace-nowrap";
  const td = "px-2 py-1.5 text-xs tabular-nums";

  const renderRow = (r: AccumRow, i: number) => {
    const isAcc = side === "accumulation";
    const pct = isAcc ? r.accumPct : r.distPct;
    const pctLabel = isAcc ? "Accum %" : "Dist %";
    const rank = safePage * PAGE_SIZE + i + 1;
    return (
      <tr key={`${r.symbol}-${r.brokerId}`} className="border-b border-border/50 hover:bg-surface-2/60">
        <td className={`${td} text-center text-muted`}>{rank}</td>
        <td className={td}>
          <span className="font-bold text-foreground">{r.symbol}</span>
          {r.ltp != null ? (
            <span className="block text-[9px] text-muted tabular-nums">
              LTP {num(r.ltp, 1)}
              {r.changePct != null ? (
                <span className={r.changePct >= 0 ? " text-up" : " text-down"}>
                  {" "}
                  {r.changePct >= 0 ? "+" : ""}
                  {num(r.changePct, 2)}%
                </span>
              ) : null}
            </span>
          ) : null}
        </td>
        <td className={`${td} whitespace-nowrap`}>
          <span className={`inline-block rounded px-1.5 py-0.5 text-[11px] font-bold ${isAcc ? "bg-[#00cc44] text-white" : "bg-[#e60000] text-white"}`}>
            {r.brokerId}
          </span>
        </td>
        <td className={`${td} text-right text-up`}>{num(r.buyQty)}</td>
        <td className={`${td} text-right text-muted`}>{num(r.avgBuyRate, 2)}</td>
        <td className={`${td} text-right text-down`}>{num(r.sellQty)}</td>
        <td className={`${td} text-right text-muted`}>{num(r.avgSellRate, 2)}</td>
        <td className={`${td} text-right font-bold ${r.netQty > 0 ? "text-up" : "text-down"}`}>
          {r.netQty > 0 ? "+" : ""}
          {num(r.netQty)}
        </td>
        <td className={`${td} text-right font-bold ${isAcc ? "text-up" : "text-down"}`} title={pctLabel}>
          {pctBar(pct, side)}
        </td>
        <td className={`${td} text-right text-foreground`}>{cr(r.turnoverAmt)}</td>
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
    );
  };

  return (
    <section aria-label="Broker Accumulation and Distribution" className="rounded-xl border border-border bg-surface">
      <div className="border-b border-border px-3 py-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-bold text-foreground">Broker Accumulation &amp; Distribution</h2>
          <span className="text-[11px] text-muted tabular-nums">
            {rangeLabel ? `${rangeLabel} · ` : ""}
            {data?.daysUsed ? `${data.daysUsed} stored day(s)` : ""}
          </span>
        </div>
        <p className="mt-0.5 text-[11px] text-muted">
          Which brokers are quietly buying (accumulation) or selling (distribution) each stock. Accumulation % = net bought ÷ total bought.
        </p>

        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <div className="flex rounded-full border border-border bg-surface p-0.5" role="tablist" aria-label="Side">
            <button
              role="tab"
              aria-selected={side === "accumulation"}
              onClick={() => { setSide("accumulation"); setPage(0); }}
              className={`rounded-full px-3 py-1 text-[11px] font-bold transition ${side === "accumulation" ? "bg-[#00cc44] text-white" : "text-muted hover:text-foreground"}`}
            >
              🟢 Accumulation ({data?.accumulationCount ?? accumulation.length})
            </button>
            <button
              role="tab"
              aria-selected={side === "distribution"}
              onClick={() => { setSide("distribution"); setPage(0); }}
              className={`rounded-full px-3 py-1 text-[11px] font-bold transition ${side === "distribution" ? "bg-[#e60000] text-white" : "text-muted hover:text-foreground"}`}
            >
              🔴 Distribution ({data?.distributionCount ?? distribution.length})
            </button>
          </div>

          <div className="flex flex-wrap gap-1" aria-label="Range">
            {RANGES.map((r) => (
              <button
                key={r.key}
                onClick={() => { setRange(r.key); setPage(0); }}
                className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                  range === r.key ? "bg-primary text-white" : "text-muted hover:bg-surface-2 hover:text-foreground"
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-2">
          <input
            value={query}
            onChange={(e) => { setQuery(e.target.value.toUpperCase()); setPage(0); }}
            placeholder="Search symbol…"
            className="h-8 w-full max-w-[160px] rounded-md border border-border bg-background px-2 text-xs outline-none focus:border-primary"
          />
          <input
            value={brokerQuery}
            onChange={(e) => { setBrokerQuery(e.target.value.trim()); setPage(0); }}
            placeholder="Broker No. e.g. 58"
            inputMode="numeric"
            className="h-8 w-[130px] rounded-md border border-border bg-background px-2 text-xs outline-none focus:border-primary"
          />
          <select
            value={sortKey}
            onChange={(e) => setSortKey(e.target.value as typeof sortKey)}
            className="h-8 rounded-md border border-border bg-background px-2 text-xs text-muted outline-none focus:border-primary"
            aria-label="Sort by"
          >
            <option value="net">Sort: Net Qty</option>
            <option value="pct">Sort: {side === "accumulation" ? "Accum %" : "Dist %"}</option>
            <option value="turnover">Sort: Turnover</option>
          </select>
          <span className="ml-auto text-[11px] text-muted tabular-nums">{rows.length} rows</span>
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

      {loading && !data && <p className="px-3 py-6 text-center text-xs text-muted">Loading broker activity…</p>}

      {data && data.s === "pending" && (
        <p className="px-3 py-6 text-center text-xs text-muted">
          {data.message ?? "No verified broker data for this range yet."}
        </p>
      )}

      {data && data.s === "ok" && (
        <>
          <div className={`grid grid-cols-2 gap-2 px-3 py-3 sm:grid-cols-4 ${compact ? "" : ""}`}>
            <div className="rounded-lg border border-border bg-surface-2/40 px-2.5 py-2">
              <div className="text-[9px] font-semibold uppercase tracking-wider text-muted">🟢 Accumulating rows</div>
              <div className="mt-0.5 text-[13px] font-bold tabular-nums text-up">{num(data.accumulationCount ?? accumulation.length)}</div>
            </div>
            <div className="rounded-lg border border-border bg-surface-2/40 px-2.5 py-2">
              <div className="text-[9px] font-semibold uppercase tracking-wider text-muted">Top net bought</div>
              <div className="mt-0.5 text-[13px] font-bold tabular-nums text-foreground">
                {accumulation[0] ? `${accumulation[0].symbol} · ${num(accumulation[0].netQty)}` : "—"}
              </div>
            </div>
            <div className="rounded-lg border border-border bg-surface-2/40 px-2.5 py-2">
              <div className="text-[9px] font-semibold uppercase tracking-wider text-muted">🔴 Distributing rows</div>
              <div className="mt-0.5 text-[13px] font-bold tabular-nums text-down">{num(data.distributionCount ?? distribution.length)}</div>
            </div>
            <div className="rounded-lg border border-border bg-surface-2/40 px-2.5 py-2">
              <div className="text-[9px] font-semibold uppercase tracking-wider text-muted">Top net sold</div>
              <div className="mt-0.5 text-[13px] font-bold tabular-nums text-foreground">
                {distribution[0] ? `${distribution[0].symbol} · ${num(distribution[0].netQty)}` : "—"}
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] border-collapse">
              <thead>
                <tr className="border-b border-border bg-surface-2/40">
                  <th className={`${th} text-center`}>#</th>
                  <th className={th}>Stock</th>
                  <th className={th}>Broker</th>
                  <th className={`${th} text-right`}>Buy Qty</th>
                  <th className={`${th} text-right`}>Avg Buy</th>
                  <th className={`${th} text-right`}>Sell Qty</th>
                  <th className={`${th} text-right`}>Avg Sell</th>
                  <th className={`${th} text-right`}>Net Qty</th>
                  <th className={`${th} text-right`}>{side === "accumulation" ? "Accum %" : "Dist %"}</th>
                  <th className={`${th} text-right`}>Turnover</th>
                  <th className={th}>Chart</th>
                </tr>
              </thead>
              <tbody>{visible.map(renderRow)}</tbody>
            </table>
            {!visible.length && (
              <p className="px-3 py-6 text-center text-xs text-muted">No rows match this filter.</p>
            )}
          </div>

          {rows.length > PAGE_SIZE && (
            <div className="flex items-center justify-between border-t border-border px-3 py-2 text-[11px] text-muted">
              <span className="tabular-nums">
                Page {safePage + 1} of {totalPages} · {rows.length} rows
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

          <p className="border-t border-border/60 px-3 py-2 text-[10px] text-muted">
            Accumulation % = net bought ÷ bought (ShareHub definition). Avg buy rate is a reference support level — where the broker actually bought.
            {data.droppedInvalid ? ` ${num(data.droppedInvalid)} invalid stored row(s) skipped.` : ""}
          </p>
        </>
      )}
    </section>
  );
}
