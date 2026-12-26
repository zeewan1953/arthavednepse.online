"use client";
import { useEffect, useMemo, useState } from "react";
import { readCache, writeCache } from "@/lib/clientCache";
import Link from "next/link";

const PERIODS = [
  { key: "1D", label: "Today" },
  { key: "1W", label: "1 Week" },
  { key: "1M", label: "1 Month" },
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

type StockFlow = {
  stock: string;
  netValue: number;
  buyValue: number;
  sellValue: number;
  buyerPercent: number;
  sellerPercent: number;
  status: string;
  statusEmoji: string;
  confidence: number;
  buyer: string;
  seller: string;
};

type BrokerAnalysisResp = {
  zeroSum?: StockFlow[];
  brokerNetHoldings?: Array<{ broker: string; buyAmt: number; sellAmt: number; netAmt: number; stockCount: number; totalVolume: number }>;
};

const num = (n: number | null | undefined, dp = 0) =>
  n == null || !Number.isFinite(n)
    ? "—"
    : n.toLocaleString("en-IN", { minimumFractionDigits: dp, maximumFractionDigits: dp });

const rsRate = (n: number | null | undefined) =>
  n == null || !Number.isFinite(n) ? "—" : n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const cr = (n: number | null | undefined) => {
  if (n == null || !Number.isFinite(n)) return "—";
  if (Math.abs(n) >= 1e7) return `Rs. ${(n / 1e7).toLocaleString("en-IN", { maximumFractionDigits: 2 })} Cr`;
  if (Math.abs(n) >= 1e5) return `Rs. ${(n / 1e5).toLocaleString("en-IN", { maximumFractionDigits: 2 })} L`;
  return `Rs. ${n.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
};

export default function ZeroSumFloorsheet({ compact = false }: { compact?: boolean }) {
  const [symbol, setSymbol] = useState("ADBL");
  const [input, setInput] = useState("ADBL");
  const [period, setPeriod] = useState<PeriodKey>("1D");
  const cacheKey = `ba:zerosum:${symbol}:${period}`;
  const [data, setData] = useState<Resp | null>(() => readCache<Resp>(cacheKey));
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);

  // Stock Flow Ranking (market-wide) from broker-analysis
  const [stockFlow, setStockFlow] = useState<StockFlow[]>([]);
  const [stockFlowLoading, setStockFlowLoading] = useState(false);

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

  // Fetch market-wide stock flow ranking
  useEffect(() => {
    let alive = true;
    setStockFlowLoading(true);
    fetch("/api/broker-analysis", { cache: "no-store" })
      .then((r) => r.json())
      .then((j: BrokerAnalysisResp) => {
        if (!alive) return;
        setStockFlow(Array.isArray(j.zeroSum) ? j.zeroSum : []);
      })
      .catch(() => {})
      .finally(() => { if (alive) setStockFlowLoading(false); });
    return () => { alive = false; };
  }, []);

  const holding = data?.holding ?? [];
  const release = data?.release ?? [];

  const brokers = useMemo(() => {
    const map = new Map<string, { buyQty: number; buyAmt: number; sellQty: number; sellAmt: number }>();
    for (const r of holding) {
      const e = map.get(r.brokerId) ?? { buyQty: 0, buyAmt: 0, sellQty: 0, sellAmt: 0 };
      e.buyQty += r.qty;
      e.buyAmt += r.amt;
      map.set(r.brokerId, e);
    }
    for (const r of release) {
      const e = map.get(r.brokerId) ?? { buyQty: 0, buyAmt: 0, sellQty: 0, sellAmt: 0 };
      e.sellQty += r.qty;
      e.sellAmt += r.amt;
      map.set(r.brokerId, e);
    }
    return Array.from(map.entries())
      .map(([id, v]) => ({ id, ...v, total: v.buyAmt + v.sellAmt, net: v.buyAmt - v.sellAmt }))
      .sort((a, b) => b.total - a.total);
  }, [holding, release]);

  const totalBuyAmt = brokers.reduce((s, b) => s + b.buyAmt, 0);
  const totalSellAmt = brokers.reduce((s, b) => s + b.sellAmt, 0);
  const totalMatched = Math.min(totalBuyAmt, totalSellAmt);
  const netImbalance = totalBuyAmt - totalSellAmt;
  const total = totalBuyAmt + totalSellAmt;
  const buyPct = total > 0 ? (totalBuyAmt / total) * 100 : 0;
  const sellPct = total > 0 ? (totalSellAmt / total) * 100 : 0;
  const maxBrokerTotal = brokers.length ? Math.max(...brokers.map((b) => b.total)) : 1;

  // Stock flow ranking sorted by abs net flow
  const stockRanking = useMemo(() => {
    return [...stockFlow]
      .sort((a, b) => Math.abs(b.netValue) - Math.abs(a.netValue))
      .slice(0, 15);
  }, [stockFlow]);
  const maxStockFlow = stockRanking.length ? Math.max(...stockRanking.map((s) => Math.abs(s.netValue)), 1) : 1;

  // Flow insight
  const insight = useMemo(() => {
    const topBuyer = brokers.length ? brokers.reduce((a, b) => (a.buyAmt > b.buyAmt ? a : b), brokers[0]) : null;
    const topSeller = brokers.length ? brokers.reduce((a, b) => (a.sellAmt > b.sellAmt ? a : b), brokers[0]) : null;
    const netBuyers = brokers.filter((b) => b.net > 0).length;
    const netSellers = brokers.filter((b) => b.net < 0).length;
    const topStock = stockRanking.length ? stockRanking[0] : null;
    const strongBuyStocks = stockFlow.filter((s) => s.netValue > 0).length;
    const strongSellStocks = stockFlow.filter((s) => s.netValue < 0).length;
    return { topBuyer, topSeller, netBuyers, netSellers, topStock, strongBuyStocks, strongSellStocks };
  }, [brokers, stockRanking, stockFlow]);

  const rangeLabel =
    data?.fromDate && data?.toDate
      ? data.fromDate === data.toDate
        ? data.toDate
        : `${data.fromDate} → ${data.toDate}`
      : "";

  const submitSymbol = () => {
    const s = input.trim().toUpperCase();
    if (s) setSymbol(s);
  };

  return (
    <section className="rounded-xl border border-border bg-surface shadow-sm overflow-hidden">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div>
          <h2 className="text-[15px] font-bold text-foreground">Zero-Sum Floorsheet</h2>
          <p className="text-[11px] text-muted">Market Flow Intelligence</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-lg border border-border bg-background p-0.5">
            {PERIODS.map((p) => (
              <button
                key={p.key}
                onClick={() => setPeriod(p.key)}
                className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${period === p.key ? "bg-primary text-white" : "text-muted hover:text-foreground"}`}
              >
                {p.label}
              </button>
            ))}
          </div>
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && submitSymbol()}
            placeholder="Symbol"
            className="h-8 w-24 rounded-md border border-border bg-background px-2 text-xs font-semibold uppercase outline-none focus:border-primary"
          />
          <button
            onClick={submitSymbol}
            className="h-8 rounded-md bg-primary px-3 text-[11px] font-semibold text-white hover:opacity-90"
          >
            Go
          </button>
          <button
            onClick={() => setRetryTick((t) => t + 1)}
            className="h-8 rounded-md border border-border bg-background px-3 text-[11px] font-semibold text-muted hover:text-foreground"
          >
            Refresh
          </button>
        </div>
      </div>

      {loading && !data && (
        <div className="px-4 py-8 text-center text-[12px] text-muted">Loading…</div>
      )}
      {err && (
        <div className="px-4 py-4 text-center text-[12px] text-down">
          {err}{" "}
          <button onClick={() => setRetryTick((t) => t + 1)} className="font-semibold underline">
            Retry
          </button>
        </div>
      )}

      {data && data.s !== "error" && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 px-4 py-2 text-[10px] text-muted">
            <span>
              {data.symbol ?? symbol}
              {rangeLabel ? ` · ${rangeLabel}` : ""}
              {data.daysUsed ? ` · ${data.daysUsed} day(s)` : ""}
            </span>
            <span>
              LTP {rsRate(data.ltp)}
              {data.balanced === false ? " · Unbalanced" : ""}
            </span>
          </div>

          {data.s === "pending" && (
            <div className="px-4 py-6 text-center text-[12px] text-muted">
              {data.message ?? "No data available."}
            </div>
          )}

          {data.s === "ok" && (
            <>
              {/* Main Turnover Summary Card */}
              <div className="border-b border-border/60 px-4 py-3">
                <div className="rounded-lg border border-border bg-surface-2/40 p-3">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-muted">
                    Total Matched Turnover
                  </div>
                  <div className="mt-1 text-[18px] font-bold tabular-nums text-foreground">
                    {cr(totalMatched)}
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
                    <div>
                      <div className="text-[9px] font-semibold uppercase tracking-wider text-muted">Buyer Value</div>
                      <div className="text-[13px] font-bold tabular-nums text-up">{cr(totalBuyAmt)}</div>
                    </div>
                    <div>
                      <div className="text-[9px] font-semibold uppercase tracking-wider text-muted">Seller Value</div>
                      <div className="text-[13px] font-bold tabular-nums text-down">{cr(totalSellAmt)}</div>
                    </div>
                    <div>
                      <div className="text-[9px] font-semibold uppercase tracking-wider text-muted">Net Imbalance</div>
                      <div className={`text-[13px] font-bold tabular-nums ${netImbalance >= 0 ? "text-up" : "text-down"}`}>
                        {cr(netImbalance)}
                      </div>
                    </div>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-3">
                    <div>
                      <div className="text-[9px] font-semibold uppercase tracking-wider text-muted">Buyer Share</div>
                      <div className="text-[13px] font-bold tabular-nums text-up">{buyPct.toFixed(1)}%</div>
                    </div>
                    <div>
                      <div className="text-[9px] font-semibold uppercase tracking-wider text-muted">Seller Share</div>
                      <div className="text-[13px] font-bold tabular-nums text-down">{sellPct.toFixed(1)}%</div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Buyer vs Seller Comparison Bar */}
              <div className="border-b border-border/60 px-4 py-3">
                <div className="mb-2 text-[11px] font-bold text-foreground">Buyer vs Seller</div>
                <div className="flex h-6 overflow-hidden rounded-full bg-surface-2" title={`Buy ${cr(totalBuyAmt)} · Sell ${cr(totalSellAmt)}`}>
                  <div
                    className="flex items-center justify-start pl-2 text-[10px] font-bold text-white transition-all duration-500"
                    style={{ width: `${buyPct}%`, background: "var(--up, #0AA64F)" }}
                  >
                    {buyPct > 12 ? `Buy ${buyPct.toFixed(0)}%` : ""}
                  </div>
                  <div
                    className="flex items-center justify-end pr-2 text-[10px] font-bold text-white transition-all duration-500"
                    style={{ width: `${sellPct}%`, background: "var(--down, #E53945)" }}
                  >
                    {sellPct > 12 ? `Sell ${sellPct.toFixed(0)}%` : ""}
                  </div>
                </div>
                <div className="mt-1 flex justify-between text-[10px] text-muted">
                  <span className="text-up">{cr(totalBuyAmt)}</span>
                  <span className="text-down">{cr(totalSellAmt)}</span>
                </div>
              </div>

              {/* Broker Activity */}
              <div className="border-b border-border/60 px-4 py-3">
                <div className="mb-2 flex items-center justify-between">
                  <div>
                    <div className="text-[11px] font-bold text-foreground">Broker Activity</div>
                    <div className="text-[10px] text-muted">Broker-wise Buy / Sell Comparison</div>
                  </div>
                  <span className="text-[10px] text-muted tabular-nums">
                    {brokers.length} brokers
                  </span>
                </div>
                <div className="max-h-[420px] overflow-y-auto">
                  {brokers.map((b) => (
                    <div key={b.id} className="mb-2 rounded-md border border-border/60 px-2 py-1.5">
                      <div className="mb-1 flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-foreground">Broker {b.id}</span>
                        <span className="tabular-nums text-muted">{cr(b.total)}</span>
                      </div>
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="w-8 text-[9px] font-semibold text-up">Buy</span>
                          <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-2">
                            <div
                              className="h-full rounded-full transition-all duration-500"
                              style={{ width: `${(b.buyAmt / maxBrokerTotal) * 100}%`, background: "var(--up, #0AA64F)" }}
                              title={`Buy ${cr(b.buyAmt)}`}
                            />
                          </div>
                          <span className="w-16 text-right text-[9px] tabular-nums text-muted">{cr(b.buyAmt)}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="w-8 text-[9px] font-semibold text-down">Sell</span>
                          <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-2">
                            <div
                              className="h-full rounded-full transition-all duration-500"
                              style={{ width: `${(b.sellAmt / maxBrokerTotal) * 100}%`, background: "var(--down, #E53945)" }}
                              title={`Sell ${cr(b.sellAmt)}`}
                            />
                          </div>
                          <span className="w-16 text-right text-[9px] tabular-nums text-muted">{cr(b.sellAmt)}</span>
                        </div>
                      </div>
                      <div className="mt-1 text-[9px] text-muted">
                        Net:{" "}
                        <span className={b.net >= 0 ? "text-up" : "text-down"}>
                          {cr(b.net)}
                        </span>
                      </div>
                    </div>
                  ))}
                  {brokers.length === 0 && (
                    <div className="py-4 text-center text-[11px] text-muted">No broker data.</div>
                  )}
                </div>
              </div>

              {/* Stock Flow Ranking */}
              <div className="border-b border-border/60 px-4 py-3">
                <div className="mb-2 flex items-center justify-between">
                  <div>
                    <div className="text-[11px] font-bold text-foreground">Stock Flow Ranking</div>
                    <div className="text-[10px] text-muted">Top Net Flow (diverging)</div>
                  </div>
                  <span className="text-[10px] text-muted tabular-nums">
                    {stockRanking.length} stocks
                  </span>
                </div>
                {stockFlowLoading && stockRanking.length === 0 && (
                  <div className="py-4 text-center text-[11px] text-muted">Loading…</div>
                )}
                {!stockFlowLoading && stockRanking.length === 0 && (
                  <div className="py-4 text-center text-[11px] text-muted">No stock flow data.</div>
                )}
                <div className="space-y-1.5">
                  {stockRanking.map((s) => {
                    const pct = (Math.abs(s.netValue) / maxStockFlow) * 100;
                    const isPos = s.netValue >= 0;
                    return (
                      <div key={s.stock} className="flex items-center gap-2" title={`${s.stock}: ${cr(s.netValue)} net`}>
                        <span className="w-14 text-[10px] font-semibold text-foreground truncate">{s.stock}</span>
                        <div className="flex-1 flex items-center justify-center h-4">
                          <div className="w-1/2 flex justify-end">
                            {isPos && (
                              <div
                                className="h-2.5 rounded-l-full transition-all duration-500"
                                style={{ width: `${pct}%`, background: "var(--up, #0AA64F)", maxWidth: "100%" }}
                              />
                            )}
                          </div>
                          <div className="w-px h-4 bg-border/60" />
                          <div className="w-1/2 flex justify-start">
                            {!isPos && (
                              <div
                                className="h-2.5 rounded-r-full transition-all duration-500"
                                style={{ width: `${pct}%`, background: "var(--down, #E53945)", maxWidth: "100%" }}
                              />
                            )}
                          </div>
                        </div>
                        <span className={`w-16 text-right text-[9px] tabular-nums font-semibold ${isPos ? "text-up" : "text-down"}`}>
                          {isPos ? "+" : ""}{s.netValue.toFixed(2)} Cr
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Flow Insight */}
              <div className="border-b border-border/60 px-4 py-3">
                <div className="mb-2 text-[11px] font-bold text-foreground">Flow Insight</div>
                <div className="space-y-1.5 text-[11px] text-muted">
                  {insight.topBuyer && (
                    <div>
                      <span className="font-semibold text-foreground">Top Buyer Broker:</span>{" "}
                      Broker {insight.topBuyer.id} ({cr(insight.topBuyer.buyAmt)})
                    </div>
                  )}
                  {insight.topSeller && (
                    <div>
                      <span className="font-semibold text-foreground">Top Seller Broker:</span>{" "}
                      Broker {insight.topSeller.id} ({cr(insight.topSeller.sellAmt)})
                    </div>
                  )}
                  <div>
                    <span className="font-semibold text-foreground">Net Buyers / Sellers:</span>{" "}
                    {insight.netBuyers} buy vs {insight.netSellers} sell
                  </div>
                  <div>
                    <span className="font-semibold text-foreground">Stock Flow:</span>{" "}
                    {insight.strongBuyStocks} accumulating, {insight.strongSellStocks} distributing
                  </div>
                  {insight.topStock && (
                    <div>
                      <span className="font-semibold text-foreground">Top Flow Stock:</span>{" "}
                      {insight.topStock.stock} ({insight.topStock.netValue >= 0 ? "+" : ""}{insight.topStock.netValue.toFixed(2)} Cr)
                    </div>
                  )}
                  {brokers.length === 0 && stockRanking.length === 0 && (
                    <div className="text-[11px] text-muted">Insight unavailable — insufficient data.</div>
                  )}
                </div>
              </div>

              <p className="border-t border-border/60 px-3 py-2 text-[10px] text-muted">
                Holding = brokers that bought (accumulation). Release = brokers that sold (distribution).
                <Link
                  href={`/chart?symbol=${encodeURIComponent(data.symbol ?? symbol)}`}
                  className="ml-1 font-semibold text-primary hover:underline"
                >
                  Open {data.symbol ?? symbol} chart
                </Link>
              </p>
            </>
          )}
        </>
      )}
    </section>
  );
}