"use client";
import { useEffect, useMemo, useState } from "react";
import { readCache, writeCache } from "@/lib/clientCache";

type StockRow = {
  symbol: string;
  buyQty: number;
  buyAmt: number;
  sellQty: number;
  sellAmt: number;
  netQty: number;
  netAmt: number;
};

type BrokerResp = {
  stocks: StockRow[];
  totals: { buyAmt: number; sellAmt: number; netAmt: number };
  fromDate?: string;
  toDate?: string;
  message?: string;
};

const rs = (n: number) => {
  const abs = Math.abs(n);
  if (abs >= 1e7) return `Rs. ${(n / 1e7).toFixed(2)} Cr`;
  if (abs >= 1e5) return `Rs. ${(n / 1e5).toFixed(2)} L`;
  if (abs >= 1e3) return `Rs. ${(n / 1e3).toFixed(1)}K`;
  return `Rs. ${Math.round(n).toLocaleString("en-IN")}`;
};

const qtyShort = (n: number) => {
  const abs = Math.abs(n);
  if (abs >= 1e5) return `${(n / 1e5).toFixed(1).replace(/\.0$/, "")}L`;
  if (abs >= 1e3) return `${(n / 1e3).toFixed(1).replace(/\.0$/, "")}K`;
  return `${Math.round(n).toLocaleString("en-IN")}`;
};

const avgOf = (amt: number, qty: number) =>
  qty > 0 ? `Rs. ${(amt / qty).toLocaleString("en-IN", { maximumFractionDigits: 2 })}` : "—";

const pctOf = (part: number, total: number) =>
  total > 0 ? `${((part / total) * 100).toFixed(1)}% of total` : "—";

function SideCard({ s, side, totalAmt }: { s: StockRow; side: "buy" | "sell"; totalAmt: number }) {
  const isBuy = side === "buy";
  const amt = isBuy ? s.buyAmt : s.sellAmt;
  const qty = isBuy ? s.buyQty : s.sellQty;
  const oppAmt = isBuy ? s.sellAmt : s.buyAmt;
  return (
    <div className="min-w-0 rounded-lg border border-border bg-surface px-2.5 py-2">
      <div className="flex items-baseline justify-between gap-2">
        <span className="truncate text-[12px] font-bold text-foreground">{s.symbol}</span>
        <span className={`shrink-0 text-[12px] font-bold tabular-nums ${isBuy ? "text-up" : "text-down"}`}>
          {rs(amt)}
        </span>
      </div>
      <div className="mt-0.5 flex flex-wrap gap-x-2 text-[10px] text-muted tabular-nums">
        <span>{qtyShort(qty)} shares</span>
        <span>· {pctOf(amt, totalAmt)}</span>
      </div>
      <div className="mt-1 grid grid-cols-2 gap-x-2 text-[10px] tabular-nums">
        <span className="text-muted">
          Quantity <span className="font-semibold text-foreground">{qtyShort(qty)}</span>
        </span>
        <span className="text-muted">
          Avg Price <span className="font-semibold text-foreground">{avgOf(amt, qty)}</span>
        </span>
      </div>
      <div className="mt-0.5 text-[10px] tabular-nums">
        <span className="text-muted">{isBuy ? "Also Sold" : "Also Bought"} </span>
        <span className={`font-semibold ${oppAmt > 0 ? (isBuy ? "text-down" : "text-up") : "text-muted"}`}>
          {oppAmt > 0 ? rs(oppAmt) : "—"}
        </span>
      </div>
    </div>
  );
}

function BothCard({ s }: { s: StockRow }) {
  return (
    <div className="min-w-0 rounded-lg border border-border bg-surface px-2.5 py-2">
      <div className="truncate text-[12px] font-bold text-foreground">{s.symbol}</div>
      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] tabular-nums">
        <span className="text-up">Buy {qtyShort(s.buyQty)} · {rs(s.buyAmt)}</span>
        <span className="text-down">Sell {qtyShort(s.sellQty)} · {rs(s.sellAmt)}</span>
      </div>
      <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] text-muted tabular-nums">
        <span>Avg buy {avgOf(s.buyAmt, s.buyQty)}</span>
        <span>Avg sell {avgOf(s.sellAmt, s.sellQty)}</span>
        <span>
          Net{" "}
          <span className={`font-semibold ${s.netAmt >= 0 ? "text-up" : "text-down"}`}>
            {s.netAmt >= 0 ? "+" : ""}
            {rs(s.netAmt)}
          </span>
        </span>
      </div>
    </div>
  );
}

// Full stock-wise data for ONE broker, in the requested format:
// header with total buy/sell, Top Buys, Top Sells, All Stocks
// (all stocks this broker bought, then all it sold), and Net Position.
// Data comes from /api/broker/[code] (stored broker_daily_agg only).
export function BrokerStockDetail({
  brokerCode,
  brokerName,
  range = "1D",
}: {
  brokerCode: string;
  brokerName?: string;
  range?: "1D" | "3D" | "1W" | "1M" | "3M";
}) {
  const cacheKey = `ba:broker:${brokerCode}:${range}`;
  const [resp, setResp] = useState<BrokerResp | null>(() => readCache<BrokerResp>(cacheKey));
  const [loading, setLoading] = useState(() => !readCache<BrokerResp>(cacheKey));
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");

  useEffect(() => {
    let alive = true;
    const key = `ba:broker:${brokerCode}:${range}`;
    const cached = readCache<BrokerResp>(key);
    if (cached) setResp(cached);
    setError(null);
    setLoading(true);
    fetch(`/api/broker/${brokerCode}?range=${range}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((d: BrokerResp & { error?: string }) => {
        if (!alive) return;
        if (d.error) throw new Error(d.error);
        if (d && d.stocks) { setResp(d); writeCache(key, d); }
        setLoading(false);
      })
      .catch((e) => {
        if (!alive) return;
        if (!cached) setError(e.message ?? "Failed to load");
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [brokerCode, range]);

  const stocks = useMemo(() => resp?.stocks ?? [], [resp]);
  const totalBuy = resp?.totals.buyAmt ?? stocks.reduce((a, s) => a + s.buyAmt, 0);
  const totalSell = resp?.totals.sellAmt ?? stocks.reduce((a, s) => a + s.sellAmt, 0);

  const boughtAll = useMemo(
    () => [...stocks].filter((s) => s.buyAmt > 0).sort((a, b) => b.buyAmt - a.buyAmt),
    [stocks],
  );
  const soldAll = useMemo(
    () => [...stocks].filter((s) => s.sellAmt > 0).sort((a, b) => b.sellAmt - a.sellAmt),
    [stocks],
  );
  const topBuys = boughtAll.slice(0, 10);
  const topSells = soldAll.slice(0, 10);

  const q = query.trim().toUpperCase();
  const boughtShown = q ? boughtAll.filter((s) => s.symbol.includes(q)) : boughtAll;
  const soldShown = q ? soldAll.filter((s) => s.symbol.includes(q)) : soldAll;

  const netRows = useMemo(
    () =>
      [...stocks]
        .filter((s) => s.netAmt !== 0)
        .sort((a, b) => Math.abs(b.netAmt) - Math.abs(a.netAmt))
        .slice(0, 20),
    [stocks],
  );

  if (loading && !resp) {
    return (
      <div className="flex items-center justify-center py-6">
        <div className="h-5 w-5 animate-spin rounded-full border-2 border-border border-t-primary" />
        <span className="ml-2 text-xs text-muted">Loading stock data…</span>
      </div>
    );
  }
  if (error && !resp) return <p className="py-4 text-center text-xs text-down">Stock data failed: {error}</p>;
  if (!stocks.length) {
    return <p className="py-4 text-center text-xs text-muted">{resp?.message ?? "No stock data for this broker in this range."}</p>;
  }

  const gridCls = "grid grid-cols-1 gap-2 min-[560px]:grid-cols-2 xl:grid-cols-3";
  const title = brokerName ? `${brokerName} - Stock Activity` : `Broker ${brokerCode} - Stock Activity`;

  return (
    <div className="w-full min-w-0">
      <div className="mb-3">
        <h4 className="truncate text-[13px] font-bold text-foreground">{title}</h4>
        <p className="mt-0.5 text-[10px] text-muted tabular-nums">
          Broker Code: <span className="font-semibold text-foreground">{brokerCode}</span>
          {" | "}Total Buy: <span className="font-semibold text-up">{rs(totalBuy)}</span>
          {" | "}Total Sell: <span className="font-semibold text-down">{rs(totalSell)}</span>
          {resp?.fromDate && resp?.toDate
            ? ` | ${resp.fromDate === resp.toDate ? resp.toDate : `${resp.fromDate} → ${resp.toDate}`}`
            : ""}
        </p>
      </div>

      {topBuys.length > 0 && (
        <div className="mb-3">
          <h5 className="mb-1.5 text-[11px] font-bold text-foreground">🟢 Top Buys</h5>
          <div className={gridCls}>
            {topBuys.map((s) => (
              <SideCard key={s.symbol} s={s} side="buy" totalAmt={totalBuy} />
            ))}
          </div>
        </div>
      )}

      {topSells.length > 0 && (
        <div className="mb-3">
          <h5 className="mb-1.5 text-[11px] font-bold text-foreground">🔴 Top Sells</h5>
          <div className={gridCls}>
            {topSells.map((s) => (
              <SideCard key={s.symbol} s={s} side="sell" totalAmt={totalSell} />
            ))}
          </div>
        </div>
      )}

      <div className="mb-3">
        <div className="mb-1.5 flex flex-wrap items-center gap-2">
          <h5 className="text-[11px] font-bold text-foreground">📊 All Stocks</h5>
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search stock…"
            className="h-7 w-full max-w-[150px] rounded border border-border bg-background px-2 text-[10px] outline-none focus:border-primary"
          />
        </div>

        <h6 className="mb-1 text-[10px] font-semibold text-foreground">
          Stocks This Broker BOUGHT ({boughtShown.length})
        </h6>
        <div className={`${gridCls} mb-3 max-h-[400px] overflow-y-auto pr-0.5`}>
          {boughtShown.map((s) => (
            <SideCard key={s.symbol} s={s} side="buy" totalAmt={totalBuy} />
          ))}
          {!boughtShown.length && <p className="text-xs text-muted">None bought in this range.</p>}
        </div>

        <h6 className="mb-1 text-[10px] font-semibold text-foreground">
          Stocks This Broker SOLD ({soldShown.length})
        </h6>
        <div className={`${gridCls} max-h-[400px] overflow-y-auto pr-0.5`}>
          {soldShown.map((s) => (
            <SideCard key={s.symbol} s={s} side="sell" totalAmt={totalSell} />
          ))}
          {!soldShown.length && <p className="text-xs text-muted">None sold in this range.</p>}
        </div>
      </div>

      {netRows.length > 0 && (
        <div>
          <h5 className="mb-1 text-[11px] font-bold text-foreground">Net Position (Buy - Sell)</h5>
          <div className="overflow-hidden rounded-lg border border-border">
            {netRows.map((s) => (
              <div
                key={s.symbol}
                className="flex items-center justify-between gap-2 border-b border-border/50 bg-surface px-2.5 py-1.5 last:border-b-0"
              >
                <span className="min-w-0">
                  <span className="block truncate text-[11px] font-bold text-foreground">{s.symbol}</span>
                  <span className="block text-[9px] text-muted tabular-nums">
                    B: {qtyShort(s.buyQty)} | S: {qtyShort(s.sellQty)}
                  </span>
                </span>
                <span className={`shrink-0 text-[11px] font-bold tabular-nums ${s.netAmt >= 0 ? "text-up" : "text-down"}`}>
                  {s.netAmt >= 0 ? "+" : "-"}
                  {rs(Math.abs(s.netAmt))}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
