"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

type Chip = { symbol: string; qty: number; amt: number };
type BrokerTop = { code: string; name?: string; topStocks: Chip[]; topSellStocks: Chip[] };
type BrokersResp = { success: boolean; from: string | null; to: string | null; brokers: BrokerTop[]; error?: string };
type StockBroker = {
  code: string; buyQty: number; buyAmt: number; avgBuyRate: number;
  sellQty: number; sellAmt: number; avgSellRate: number;
  netQty: number; netAmt: number; matchedQty: number; holdingQty: number; holdingAmt: number;
};
type StockResp = {
  success: boolean; symbol: string; from: string | null; to: string | null;
  close: number | null; prevClose: number | null; changePct: number | null;
  avgHigh: number | null; avgLow: number | null; high52: number | null; low52: number | null;
  totals: StockBroker;
  brokers: StockBroker[];
  error?: string;
};

const fmt = (n: number) => Math.round(n).toLocaleString("en-IN");
const fmt2 = (n: number) => n.toLocaleString("en-IN", { maximumFractionDigits: 2 });

function Metric({ label, value, tone }: { label: string; value: string; tone?: "up" | "down" }) {
  return (
    <div className="rounded-md border border-border bg-surface-2/60 px-2 py-1.5">
      <div className="text-[9px] uppercase tracking-wide text-muted">{label}</div>
      <div className={`text-[12px] font-bold tabular-nums ${tone === "up" ? "text-emerald-600" : tone === "down" ? "text-red-600" : "text-foreground"}`}>{value}</div>
    </div>
  );
}

function BrokerCard({ b, onStock }: { b: BrokerTop; onStock: (s: string) => void }) {
  return (
    <div className="rounded-lg border border-border bg-surface p-2.5">
      <div className="flex items-center gap-2 mb-1.5">
        <span className="rounded bg-surface-hover px-1.5 py-0.5 text-[10px] font-bold text-muted">{b.code}</span>
        <span className="text-[11px] font-semibold text-foreground truncate">{b.name}</span>
      </div>
      <div className="space-y-1">
        <div className="flex items-start gap-1">
          <span className="mt-0.5 shrink-0 rounded bg-emerald-50 px-1 py-0.5 text-[8px] font-bold text-emerald-700">BUY</span>
          <div className="flex flex-wrap gap-1">
            {b.topStocks.length === 0 ? <span className="text-[9px] text-muted">—</span> : b.topStocks.map((s) => (
              <button key={s.symbol} onClick={() => onStock(s.symbol)}
                className="rounded-full border border-emerald-200 bg-emerald-50/60 px-1.5 py-0.5 text-[9px] font-bold text-emerald-800 hover:border-emerald-500 transition"
                title={`Buy ${fmt(s.qty)} kitta`}>{s.symbol}</button>
            ))}
          </div>
        </div>
        <div className="flex items-start gap-1">
          <span className="mt-0.5 shrink-0 rounded bg-red-50 px-1 py-0.5 text-[8px] font-bold text-red-700">SELL</span>
          <div className="flex flex-wrap gap-1">
            {b.topSellStocks.length === 0 ? <span className="text-[9px] text-muted">—</span> : b.topSellStocks.map((s) => (
              <button key={s.symbol} onClick={() => onStock(s.symbol)}
                className="rounded-full border border-red-200 bg-red-50/60 px-1.5 py-0.5 text-[9px] font-bold text-red-700 hover:border-red-500 transition"
                title={`Sell ${fmt(s.qty)} kitta`}>{s.symbol}</button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function StockModal({ data, nameMap, onClose }: { data: StockResp; nameMap: Map<string, string>; onClose: () => void }) {
  const maxBuy = Math.max(...data.brokers.map((b) => b.buyQty), 1);
  const maxSell = Math.max(...data.brokers.map((b) => b.sellQty), 1);
  const t = data.totals;
  const hasMatching = t.matchedQty > 0;
  const rows = [...data.brokers].sort((a, b) => (b.buyQty + b.sellQty) - (a.buyQty + a.sellQty));
  return (
    <div className="fixed inset-0 z-[80] flex items-start justify-center overflow-y-auto bg-black/40 p-3 sm:p-6" onClick={onClose}>
      <div className="w-full max-w-2xl rounded-xl border border-border bg-surface shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-2 border-b border-border px-3 py-2.5">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="text-[15px] font-bold text-foreground">{data.symbol}</h3>
              {data.changePct != null && (
                <span className={`text-[11px] font-bold ${data.changePct >= 0 ? "text-emerald-600" : "text-red-600"}`}>
                  {data.changePct >= 0 ? "+" : ""}{fmt2(data.changePct)}%
                </span>
              )}
            </div>
            <div className="text-[10px] text-muted">{data.from} → {data.to} · Broker-wise buy &amp; sell</div>
          </div>
          <button onClick={onClose} className="shrink-0 rounded border border-border px-2 py-1 text-[11px] font-semibold text-muted hover:text-foreground">✕</button>
        </div>

        <div className="px-3 py-2.5 space-y-3">
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            <Metric label="Close" value={data.close != null ? fmt2(data.close) : "—"} />
            <Metric label="52W High" value={data.high52 != null ? fmt2(data.high52) : "—"} />
            <Metric label="52W Low" value={data.low52 != null ? fmt2(data.low52) : "—"} />
            <Metric label="Avg High / Low" value={data.avgHigh != null && data.avgLow != null ? `${fmt2(data.avgHigh)} / ${fmt2(data.avgLow)}` : "—"} />
          </div>

          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            <Metric label="Buy Qty" value={fmt(t.buyQty)} tone="up" />
            <Metric label="Buy Amount" value={fmt(t.buyAmt)} />
            <Metric label="Avg Buy Rate" value={t.avgBuyRate ? fmt2(t.avgBuyRate) : "—"} tone="up" />
            <Metric label="Net Qty" value={`${t.netQty >= 0 ? "+" : ""}${fmt(t.netQty)}`} tone={t.netQty >= 0 ? "up" : "down"} />
            <Metric label="Sell Qty" value={fmt(t.sellQty)} tone="down" />
            <Metric label="Sell Amount" value={fmt(t.sellAmt)} />
            <Metric label="Avg Sell Rate" value={t.avgSellRate ? fmt2(t.avgSellRate) : "—"} tone="down" />
            <Metric label="Net Amount" value={fmt(t.netAmt)} tone={t.netAmt >= 0 ? "up" : "down"} />
            <Metric label="Holding Qty" value={fmt(t.holdingQty)} />
            <Metric label="Hold Amount" value={fmt(t.holdingAmt)} />
            {hasMatching && <Metric label="Matching Qty" value={fmt(t.matchedQty)} />}
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-[11px] font-bold text-foreground">Broker-wise Buy / Sell</span>
              <span className="text-[9px] text-muted">{rows.length} brokers</span>
            </div>
            {rows.length === 0 ? (
              <div className="py-6 text-center text-[11px] text-muted">No activity for this period</div>
            ) : (
              <div className="max-h-[300px] space-y-1.5 overflow-y-auto pr-1">
                {rows.map((b) => (
                  <div key={b.code} className="rounded-md border border-border bg-surface-2/40 p-1.5">
                    <div className="mb-1 flex items-center justify-between text-[10px]">
                      <span className="truncate font-semibold text-foreground">
                        <span className="mr-1 rounded bg-surface-hover px-1 py-0.5 text-[8px] font-bold text-muted">{b.code}</span>
                        {nameMap.get(b.code) ?? `Broker ${b.code}`}
                        {b.matchedQty > 0 && <span className="ml-1 rounded bg-amber-100 px-1 py-0.5 text-[8px] font-bold text-amber-700">match {fmt(b.matchedQty)}</span>}
                      </span>
                      <span className={`tabular-nums font-bold ${b.netQty >= 0 ? "text-emerald-600" : "text-red-600"}`}>{b.netQty >= 0 ? "+" : ""}{fmt(b.netQty)}</span>
                    </div>
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-1">
                        <span className="w-7 text-[8px] font-bold text-emerald-600">BUY</span>
                        <div className="h-1.5 flex-1 rounded-full bg-surface-2 overflow-hidden">
                          <div className="h-full rounded-full bg-emerald-500" style={{ width: `${(b.buyQty / maxBuy) * 100}%` }} />
                        </div>
                        <span className="w-12 text-right text-[8px] tabular-nums text-muted">{fmt(b.buyQty)}</span>
                      </div>
                      <div className="flex items-center gap-1">
                        <span className="w-7 text-[8px] font-bold text-red-600">SELL</span>
                        <div className="h-1.5 flex-1 rounded-full bg-surface-2 overflow-hidden">
                          <div className="h-full rounded-full bg-red-400" style={{ width: `${(b.sellQty / maxSell) * 100}%` }} />
                        </div>
                        <span className="w-12 text-right text-[8px] tabular-nums text-muted">{fmt(b.sellQty)}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function BrokerFavoriteNew({ brokers, range }: { brokers: { broker: string; name: string }[]; range: string }) {
  const nameMap = useMemo(() => new Map(brokers.map((b) => [b.broker, b.name])), [brokers]);
  const [data, setData] = useState<BrokersResp | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [selectedStock, setSelectedStock] = useState<string | null>(null);
  const [stockData, setStockData] = useState<StockResp | null>(null);
  const [stockLoading, setStockLoading] = useState(false);

  const load = useCallback(async (r: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/broker-favorite?range=${r}`, { cache: "no-store" });
      const text = await res.text();
      let d: BrokersResp;
      try { d = JSON.parse(text) as BrokersResp; } catch { throw new Error("Server returned an invalid response. Please try again."); }
      if (!res.ok || !d.success) throw new Error(d.error || "HTTP " + res.status);
      setData(d);
    } catch (e) {
      setError((e as Error)?.message ?? "Load failed");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(range); }, [range, load]);

  const openStock = useCallback(async (symbol: string, r: string) => {
    setSelectedStock(symbol);
    setStockLoading(true);
    setStockData(null);
    try {
      const res = await fetch(`/api/broker-favorite?range=${r}&symbol=${symbol}`, { cache: "no-store" });
      const text = await res.text();
      let d: StockResp;
      try { d = JSON.parse(text) as StockResp; } catch { return; }
      if (res.ok && d.success) setStockData(d);
    } catch { /* ignore */ }
    setStockLoading(false);
  }, []);

  useEffect(() => {
    if (selectedStock) openStock(selectedStock, range);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range]);

  const closeModal = useCallback(() => { setSelectedStock(null); setStockData(null); }, []);

  useEffect(() => {
    if (!selectedStock) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") closeModal(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedStock, closeModal]);

  const brokersWithName = useMemo(() => {
    const topMap = new Map((data?.brokers ?? []).map((b) => [b.code, b]));
    return brokers.map((b) => {
      const found = topMap.get(b.broker);
      return {
        code: b.broker,
        name: b.name,
        topStocks: found?.topStocks ?? [],
        topSellStocks: found?.topSellStocks ?? [],
      };
    }).sort((a, b) => Number(a.code) - Number(b.code) || a.code.localeCompare(b.code));
  }, [data, brokers]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return brokersWithName;
    return brokersWithName.filter((b) =>
      b.code.includes(q) || (b.name ?? "").toLowerCase().includes(q) ||
      b.topStocks.some((s) => s.symbol.toLowerCase().includes(q)) ||
      b.topSellStocks.some((s) => s.symbol.toLowerCase().includes(q))
    );
  }, [brokersWithName, query]);

  if (loading || brokers.length === 0) {
    return (
      <div className="flex items-center justify-center py-16">
        <div className="h-6 w-6 animate-spin rounded-full border-2 border-border border-t-primary" />
        <span className="ml-3 text-sm text-muted">Loading broker data...</span>
      </div>
    );
  }
  if (error) {
    return (
      <div className="py-12 text-center">
        <div className="text-sm text-down font-semibold">Unable to Load Broker Data. Please Try Again.</div>
        <p className="mt-1 text-[10px] text-muted">{error}</p>
        <button onClick={() => load(range)} className="mt-3 rounded border border-border bg-surface px-3 py-1.5 text-[11px] font-semibold">Try again</button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search broker or stock..."
          className="h-8 w-64 rounded border border-border bg-background px-2 text-[10px] outline-none focus:border-primary"
        />
        <span className="text-[10px] text-muted">
          {data?.from && data?.to ? `${data.from} → ${data.to}` : ""} · {filtered.length} brokers
        </span>
        <span className="ml-auto flex items-center gap-2 text-[9px] text-muted">
          <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-emerald-500" />Top Buy</span>
          <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-red-400" />Top Sell</span>
        </span>
      </div>
      {filtered.length === 0 ? (
        <div className="py-12 text-center text-[11px] text-muted">No Matching Broker or Stock Found</div>
      ) : (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((b) => (
            <BrokerCard key={b.code} b={b} onStock={(s) => openStock(s, range)} />
          ))}
        </div>
      )}

      {selectedStock && (
        stockLoading || !stockData ? (
          <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/40 p-4" onClick={closeModal}>
            <div className="rounded-xl border border-border bg-surface px-6 py-5 text-center shadow-xl" onClick={(e) => e.stopPropagation()}>
              <div className="mx-auto h-6 w-6 animate-spin rounded-full border-2 border-border border-t-primary" />
              <div className="mt-2 text-[11px] text-muted">Loading {selectedStock}...</div>
            </div>
          </div>
        ) : (
          <StockModal data={stockData} nameMap={nameMap} onClose={closeModal} />
        )
      )}
    </div>
  );
}
