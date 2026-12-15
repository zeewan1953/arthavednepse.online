"use client";
import { useEffect, useMemo, useState } from "react";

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

const fmtInt = (n: number) => Math.round(n).toLocaleString("en-IN");
const rs = (n: number) => {
  const abs = Math.abs(n);
  if (abs >= 1e7) return `Rs. ${(n / 1e7).toFixed(2)} Cr`;
  if (abs >= 1e5) return `Rs. ${(n / 1e5).toFixed(2)} L`;
  return `Rs. ${n.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
};
const avgOf = (amt: number, qty: number) =>
  qty > 0 ? `Rs. ${(amt / qty).toLocaleString("en-IN", { maximumFractionDigits: 2 })}` : "—";
const pctOf = (part: number, total: number) =>
  total > 0 ? `${((part / total) * 100).toFixed(1)}% of total` : "—";

function StockCard({
  s,
  side,
  totalAmt,
}: {
  s: StockRow;
  side: "buy" | "sell" | "all";
  totalAmt: number;
}) {
  const isBuy = side === "buy";
  const mainAmt = side === "all" ? s.buyAmt + s.sellAmt : isBuy ? s.buyAmt : s.sellAmt;
  const mainQty = side === "all" ? s.buyQty + s.sellQty : isBuy ? s.buyQty : s.sellQty;
  return (
    <div className="min-w-0 rounded-lg border border-border bg-surface px-2.5 py-2">
      <div className="flex items-baseline justify-between gap-2">
        <span className="truncate text-[12px] font-bold text-foreground">{s.symbol}</span>
        <span className={`shrink-0 text-[12px] font-bold tabular-nums ${isBuy ? "text-up" : side === "sell" ? "text-down" : "text-foreground"}`}>
          {rs(mainAmt)}
        </span>
      </div>

      {side === "all" ? (
        <>
          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] tabular-nums">
            <span className="text-up">Buy {fmtInt(s.buyQty)} · {rs(s.buyAmt)}</span>
            <span className="text-down">Sell {fmtInt(s.sellQty)} · {rs(s.sellAmt)}</span>
          </div>
          <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] text-muted tabular-nums">
            <span>Avg buy {avgOf(s.buyAmt, s.buyQty)}</span>
            <span>Avg sell {avgOf(s.sellAmt, s.sellQty)}</span>
          </div>
        </>
      ) : (
        <>
          <div className="mt-0.5 text-[10px] text-muted tabular-nums">
            {fmtInt(mainQty)} shares · {pctOf(mainAmt, totalAmt)}
          </div>
          <div className="mt-0.5 text-[10px] text-muted tabular-nums">
            Quantity {fmtInt(mainQty)} · Avg Price {isBuy ? avgOf(s.buyAmt, s.buyQty) : avgOf(s.sellAmt, s.sellQty)}
          </div>
          <div className={`mt-0.5 text-[10px] tabular-nums ${isBuy ? "text-down" : "text-up"}`}>
            {isBuy ? `Also Sold ${rs(s.sellAmt)}` : `Also Bought ${rs(s.buyAmt)}`}
          </div>
        </>
      )}

      <div className="mt-1 border-t border-border/60 pt-1 text-[10px] tabular-nums">
        <span className="text-muted">Net (Buy−Sell) </span>
        <span className={`font-semibold ${s.netQty > 0 ? "text-up" : s.netQty < 0 ? "text-down" : "text-muted"}`}>
          {s.netQty > 0 ? "+" : ""}
          {fmtInt(s.netQty)} kitta
        </span>
        <span className={`ml-2 font-semibold ${s.netAmt >= 0 ? "text-up" : "text-down"}`}>
          {s.netAmt >= 0 ? "+" : ""}
          {rs(s.netAmt)}
        </span>
      </div>
    </div>
  );
}

// Full stock-wise data for ONE broker: top buys, top sells, and every stock
// it bought or sold in the range (buy qty/amt, sell qty/amt, net holding change).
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
  const [resp, setResp] = useState<BrokerResp | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    setShowAll(false);
    fetch(`/api/broker/${brokerCode}?range=${range}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((d: BrokerResp & { error?: string }) => {
        if (!alive) return;
        if (d.error) throw new Error(d.error);
        setResp(d);
        setLoading(false);
      })
      .catch((e) => {
        if (!alive) return;
        setError(e.message ?? "Failed to load");
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [brokerCode, range]);

  const stocks = useMemo(() => resp?.stocks ?? [], [resp]);
  const totalBuy = resp?.totals.buyAmt ?? stocks.reduce((a, s) => a + s.buyAmt, 0);
  const totalSell = resp?.totals.sellAmt ?? stocks.reduce((a, s) => a + s.sellAmt, 0);

  const topBuys = useMemo(
    () => [...stocks].filter((s) => s.buyAmt > 0).sort((a, b) => b.buyAmt - a.buyAmt).slice(0, 5),
    [stocks],
  );
  const topSells = useMemo(
    () => [...stocks].filter((s) => s.sellAmt > 0).sort((a, b) => b.sellAmt - a.sellAmt).slice(0, 5),
    [stocks],
  );
  const allRows = useMemo(() => {
    const sorted = [...stocks].sort((a, b) => b.buyAmt + b.sellAmt - (a.buyAmt + a.sellAmt));
    const q = query.trim().toUpperCase();
    return q ? sorted.filter((s) => s.symbol.includes(q)) : sorted;
  }, [stocks, query]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-6">
        <div className="h-5 w-5 animate-spin rounded-full border-2 border-border border-t-primary" />
        <span className="ml-2 text-xs text-muted">Loading stock data…</span>
      </div>
    );
  }
  if (error) return <p className="py-4 text-center text-xs text-down">Stock data failed: {error}</p>;
  if (!stocks.length) {
    return <p className="py-4 text-center text-xs text-muted">{resp?.message ?? "No stock data for this broker in this range."}</p>;
  }

  const gridCls = "grid grid-cols-1 gap-2 min-[560px]:grid-cols-2 xl:grid-cols-3";

  return (
    <div className="w-full min-w-0">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span className="text-[11px] font-bold text-foreground">
          {brokerName ? `${brokerName} — Stock Activity` : "Stock Activity"}
        </span>
        <span className="text-[10px] text-muted tabular-nums">
          Broker {brokerCode} · <span className="text-up font-semibold">Total Buy {rs(totalBuy)}</span> ·{" "}
          <span className="text-down font-semibold">Total Sell {rs(totalSell)}</span>
          {resp?.fromDate && resp?.toDate ? ` · ${resp.fromDate === resp.toDate ? resp.toDate : `${resp.fromDate} → ${resp.toDate}`}` : ""}
        </span>
      </div>

      {topBuys.length > 0 && (
        <div className="mb-3">
          <h4 className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold text-foreground">
            <span className="inline-block h-2 w-2 rounded-full bg-[#00cc44]" aria-hidden="true" /> Top Buys
          </h4>
          <div className={gridCls}>
            {topBuys.map((s) => (
              <StockCard key={s.symbol} s={s} side="buy" totalAmt={totalBuy} />
            ))}
          </div>
        </div>
      )}

      {topSells.length > 0 && (
        <div className="mb-3">
          <h4 className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold text-foreground">
            <span className="inline-block h-2 w-2 rounded-full bg-[#e60000]" aria-hidden="true" /> Top Sells
          </h4>
          <div className={gridCls}>
            {topSells.map((s) => (
              <StockCard key={s.symbol} s={s} side="sell" totalAmt={totalSell} />
            ))}
          </div>
        </div>
      )}

      <div>
        <div className="mb-1.5 flex flex-wrap items-center gap-2">
          <button
            onClick={() => setShowAll((v) => !v)}
            aria-expanded={showAll}
            className="text-[11px] font-bold text-foreground"
          >
            📊 All Stocks ({allRows.length}) {showAll ? "▲" : "▼"}
          </button>
          {showAll && (
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search stock…"
              className="h-7 w-full max-w-[160px] rounded border border-border bg-background px-2 text-[10px] outline-none focus:border-primary"
            />
          )}
        </div>
        {showAll && (
          <div className={`${gridCls} max-h-[520px] overflow-y-auto pr-0.5`}>
            {allRows.map((s) => (
              <StockCard key={s.symbol} s={s} side="all" totalAmt={totalBuy + totalSell} />
            ))}
            {!allRows.length && <p className="text-xs text-muted">No stock matches “{query}”.</p>}
          </div>
        )}
      </div>
    </div>
  );
}
