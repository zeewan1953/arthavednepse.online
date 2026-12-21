"use client";
import { useEffect, useMemo, useState } from "react";
import { readCache, writeCache } from "@/lib/clientCache";
import Link from "next/link";

const PERIODS = [
  { key: "1D", label: "Daily" },
  { key: "1W", label: "One Week" },
  { key: "1M", label: "One Month" },
  { key: "3M", label: "Three Months" },
  { key: "6M", label: "Six Months" },
  { key: "9M", label: "Nine Months" },
  { key: "1Y", label: "One Year" },
] as const;

type PeriodKey = (typeof PERIODS)[number]["key"];

type SideRow = {
  brokerId: string;
  qty: number;
  amt: number;
  avgRate: number | null;
  sharePct: number | null;
};

type Resp = {
  s: "ok" | "pending" | "error";
  symbol: string;
  period?: string;
  fromDate?: string | null;
  toDate?: string | null;
  daysUsed?: number;
  holding?: SideRow[];
  release?: SideRow[];
  totalBuyQty?: number;
  totalSellQty?: number;
  totalHolding?: number;
  totalRelease?: number;
  buyerBrokers?: number;
  sellerBrokers?: number;
  balanced?: boolean;
  diffQty?: number;
  droppedInvalid?: number;
  ltp?: number | null;
  message?: string;
  error?: string;
};

const num = (n: number | null | undefined, dp = 0) =>
  n == null || !Number.isFinite(n)
    ? "—"
    : n.toLocaleString("en-IN", { minimumFractionDigits: dp, maximumFractionDigits: dp });

const rsRate = (n: number | null | undefined) =>
  n == null || !Number.isFinite(n) ? "—" : n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function ZeroSumFloorsheet({ compact = false }: { compact?: boolean }) {
  const [symbol, setSymbol] = useState("ADBL");
  const [input, setInput] = useState("ADBL");
  const [period, setPeriod] = useState<PeriodKey>("1D");
  const cacheKey = `ba:zerosum:${symbol}:${period}`;
  const [data, setData] = useState<Resp | null>(() => readCache<Resp>(cacheKey));
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);

  useEffect(() => {
    let alive = true;
    let ctrl: AbortController | null = null;
    const key = `ba:zerosum:${symbol}:${period}`;
    const cached = readCache<Resp>(key);
    if (cached) setData(cached);
    setLoading(true);
    setErr(null);
    (async () => {
      for (let attempt = 0; attempt < 3; attempt++) {
        if (!alive) return;
        ctrl = new AbortController();
        const timer = setTimeout(() => ctrl?.abort(), 25_000);
        try {
          const res = await fetch(
            `/api/zero-sum?symbol=${encodeURIComponent(symbol)}&period=${period}`,
            { cache: "no-store", signal: ctrl.signal },
          );
          clearTimeout(timer);
          const j = (await res.json()) as Resp;
          if (!alive) return;
          if (!res.ok || j.s === "error") throw new Error(j.error ?? `HTTP ${res.status}`);
          setData(j);
          writeCache(key, j);
          return;
        } catch (e) {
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
  }, [symbol, period, retryTick]);

  const holding = data?.holding ?? [];
  const release = data?.release ?? [];
  const rangeLabel =
    data?.fromDate && data?.toDate
      ? data.fromDate === data.toDate
        ? data.toDate
        : `${data.fromDate} → ${data.toDate}`
      : "";

  const statItems = useMemo(
    () => [
      { label: "Symbol", value: data?.symbol ?? symbol },
      { label: "LTP", value: num(data?.ltp, 2) },
      { label: "Total Broker Holding", value: num(data?.totalHolding), tone: "text-up" },
      { label: "Brokers", value: `${num(data?.buyerBrokers)} Nos` },
      { label: "Total Broker Release", value: num(data?.totalRelease), tone: "text-down" },
      { label: "Brokers", value: `${num(data?.sellerBrokers)} Nos` },
    ],
    [data, symbol],
  );

  const inputCls =
    "h-8 w-full rounded-md border border-border bg-background px-2 text-xs font-semibold uppercase outline-none focus:border-primary";
  const thCls = "px-2 py-2 text-left text-[10px] font-bold uppercase tracking-wide text-muted whitespace-nowrap";
  const tdCls = "px-2 py-1.5 text-xs tabular-nums";

  const renderTable = (rows: SideRow[], side: "buy" | "sell") => (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse">
        <thead>
          <tr className="border-b border-border">
            <th className={thCls}>Symbol</th>
            <th className={thCls}>{side === "buy" ? "Buyer Broker" : "Seller Broker"}</th>
            <th className={`${thCls} text-right`}>{side === "buy" ? "Broker Holding" : "Broker Release"}</th>
            <th className={`${thCls} text-right`}>{side === "buy" ? "Avg Buy Rate" : "Avg Sell Rate"}</th>
            <th className={`${thCls} text-right`}>Share %</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.brokerId} className="border-b border-border/50 hover:bg-surface-2">
              <td className={`${tdCls} font-semibold text-foreground`}>{data?.symbol ?? symbol}</td>
              <td className={`${tdCls} font-semibold text-foreground`}>
                {r.brokerId}
              </td>
              <td className={`${tdCls} text-right font-bold ${side === "buy" ? "text-up" : "text-down"}`}>
                {num(r.qty)}
              </td>
              <td className={`${tdCls} text-right text-foreground`}>{rsRate(r.avgRate)}</td>
              <td className={`${tdCls} text-right text-muted`}>{r.sharePct == null ? "—" : `${num(r.sharePct, 1)}%`}</td>
            </tr>
          ))}
          {!rows.length && (
            <tr>
              <td colSpan={5} className="px-2 py-4 text-center text-xs text-muted">
                No {side === "buy" ? "buyer" : "seller"} brokers in this range.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );

  return (
    <section aria-label="Zero Sum Floorsheet" className="rounded-xl border border-border bg-surface">
      <div className="border-b border-border px-3 py-3">
        <h2 className="text-sm font-bold text-foreground">Zero Sum Floorsheet</h2>
        <p className="mt-0.5 text-[11px] text-muted">
          Every buy has a sell — total holding always equals total release for the selected symbol and period.
          {rangeLabel ? ` · ${rangeLabel}` : ""}
          {data?.daysUsed ? ` · ${data.daysUsed} stored day(s)` : ""}
        </p>

        <div className="mt-2 flex flex-wrap gap-1" role="tablist" aria-label="Period">
          {PERIODS.map((p) => (
            <button
              key={p.key}
              role="tab"
              aria-selected={period === p.key}
              onClick={() => setPeriod(p.key)}
              className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                period === p.key ? "bg-primary text-white" : "text-muted hover:bg-surface-2 hover:text-foreground"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        <form
          className="mt-2 flex max-w-md items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const s = input.trim().toUpperCase();
            if (s) setSymbol(s);
          }}
        >
          <label className="flex-1">
            <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-muted">Symbol</span>
            <input
              value={input}
              onChange={(e) => setInput(e.target.value.toUpperCase())}
              placeholder="e.g. ADBL"
              className={inputCls}
            />
          </label>
          <button
            type="submit"
            className="h-8 rounded-md bg-primary px-3 text-[11px] font-bold text-white hover:opacity-90"
          >
            Load
          </button>
        </form>
      </div>

      {err && (
        <div className="px-3 py-3 text-[11px] text-down">
          {err}{" "}
          <button
            onClick={() => {
              setErr(null);
              setRetryTick((v) => v + 1);
            }}
            className="ml-1 rounded-md border border-border px-2 py-0.5 text-[10px] font-semibold text-foreground hover:bg-surface-2"
          >
            Retry
          </button>
        </div>
      )}

      {loading && !data && <p className="px-3 py-6 text-center text-xs text-muted">Loading zero-sum data…</p>}

      {data && data.s === "pending" && (
        <p className="px-3 py-6 text-center text-xs text-muted">
          {data.message ?? "No verified broker data for this symbol in this period yet."}
        </p>
      )}

      {data && data.s === "ok" && (
        <>
          <div className={`grid grid-cols-2 gap-2 px-3 py-3 sm:grid-cols-3 ${compact ? "" : "lg:grid-cols-6"}`}>
            {statItems.map((it) => (
              <div key={it.label} className="rounded-lg border border-border bg-surface-2/40 px-2.5 py-2">
                <div className="text-[9px] font-semibold uppercase tracking-wider text-muted">{it.label}</div>
                <div className={`mt-0.5 text-[13px] font-bold tabular-nums ${it.tone ?? "text-foreground"}`}>{it.value}</div>
              </div>
            ))}
          </div>

          {data.balanced === false && (
            <p className="mx-3 mb-2 rounded-lg border border-warning/40 bg-warning-bg px-3 py-2 text-[11px] text-foreground">
              Stored rows do not balance for this symbol/period: buy {num(data.totalBuyQty)} vs sell{" "}
              {num(data.totalSellQty)} (difference {num(data.diffQty)}). Showing stored rows as they are.
            </p>
          )}
          {data.droppedInvalid ? (
            <p className="px-3 pb-1 text-[10px] text-muted">{num(data.droppedInvalid)} invalid stored row(s) skipped.</p>
          ) : null}

          <div className="grid grid-cols-1 gap-3 px-3 pb-3 xl:grid-cols-2">
            <div className="min-w-0 rounded-lg border border-border">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2">
                <h3 className="text-[11px] font-bold text-foreground">Broker Holding</h3>
                <span className="text-[10px] text-muted tabular-nums">
                  {num(data.totalHolding)} kitta · {num(data.buyerBrokers)} brokers
                </span>
              </div>
              <div className="max-h-[480px] overflow-y-auto">{renderTable(holding, "buy")}</div>
            </div>
            <div className="min-w-0 rounded-lg border border-border">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2">
                <h3 className="text-[11px] font-bold text-foreground">Broker Release</h3>
                <span className="text-[10px] text-muted tabular-nums">
                  {num(data.totalRelease)} kitta · {num(data.sellerBrokers)} brokers
                </span>
              </div>
              <div className="max-h-[480px] overflow-y-auto">{renderTable(release, "sell")}</div>
            </div>
          </div>

          <p className="border-t border-border/60 px-3 py-2 text-[10px] text-muted">
            Holding = brokers that bought (accumulation). Release = brokers that sold (distribution), shown negative.
            Total holding and total release match when stored rows are complete.{" "}
            <Link href={`/chart?symbol=${encodeURIComponent(data.symbol ?? symbol)}`} className="font-semibold text-primary hover:underline">
              Open {data.symbol ?? symbol} chart
            </Link>
          </p>
        </>
      )}
    </section>
  );
}
