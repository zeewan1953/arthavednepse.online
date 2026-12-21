"use client";
import { useEffect, useMemo, useState } from "react";
import { usePoll } from "@/lib/useLive";
import MobileLayout from "@/components/mobile/MobileLayout";
import MobileStatCard from "@/components/mobile/MobileStatCard";
import { npr, num, compact, pct, changeClass } from "@/lib/format";
import type { LiveMarketData } from "@/lib/types";
import Link from "next/link";

type LiveResp = { data: LiveMarketData[]; count: number };

export default function MobilePortfolio() {
  const live = usePoll<LiveResp>("/api/live", 30_000);
  const open = (live.data?.data?.length ?? 0) > 0;

  const ltpMap = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of live.data?.data ?? []) m.set(r.symbol, r.lastTradedPrice);
    return m;
  }, [live.data]);

  // LocalStorage portfolio
  const [lots, setLots] = useState<Array<{ id: string; symbol: string; qty: number; buyPrice: number; date: string }>>(() => {
    if (typeof window === "undefined") return [];
    try {
      const raw = localStorage.getItem("dari-sir-portfolio");
      return raw ? JSON.parse(raw) : [];
    } catch { return []; }
  });

  useEffect(() => {
    if (typeof window !== "undefined") localStorage.setItem("dari-sir-portfolio", JSON.stringify(lots));
  }, [lots]);

  const holdings = useMemo(() => {
    const map = new Map<string, { symbol: string; qty: number; cost: number }>();
    for (const l of lots) {
      const h = map.get(l.symbol) ?? { symbol: l.symbol, qty: 0, cost: 0 };
      h.qty += l.qty;
      h.cost += l.qty * l.buyPrice;
      map.set(l.symbol, h);
    }
    return [...map.values()].map((h) => {
      const wacc = h.qty ? h.cost / h.qty : 0;
      const ltp = ltpMap.get(h.symbol) ?? wacc;
      const current = h.qty * ltp;
      const pl = current - h.cost;
      const plPct = h.cost ? (pl / h.cost) * 100 : 0;
      return { ...h, wacc, ltp, current, pl, plPct };
    }).sort((a, b) => b.current - a.current);
  }, [lots, ltpMap]);

  const invested = holdings.reduce((a, r) => a + r.cost, 0);
  const current = holdings.reduce((a, r) => a + r.current, 0);
  const pl = current - invested;

  const [addSymbol, setAddSymbol] = useState("");
  const [addQty, setAddQty] = useState("");
  const [addPrice, setAddPrice] = useState("");

  const addLot = () => {
    if (!addSymbol || !addQty || !addPrice) return;
    setLots([...lots, {
      id: Date.now().toString(),
      symbol: addSymbol.trim().toUpperCase(),
      qty: Number(addQty),
      buyPrice: Number(addPrice),
      date: new Date().toISOString().slice(0, 10),
    }]);
    setAddSymbol(""); setAddQty(""); setAddPrice("");
  };

  const removeLot = (id: string) => {
    setLots(lots.filter((l) => l.id !== id));
  };

  return (
    <MobileLayout>
      <div className="mb-3">
        <h1 className="text-sm font-bold text-foreground">पोर्टफोलियो</h1>
        <p className="text-[9px] text-muted mt-0.5">वेटेज औसत लागत, लाइव पी/एल र सिग्नलहरू</p>

        {/* Summary */}
        <div className="grid grid-cols-2 gap-2 mb-3">
          <MobileStatCard label="लगानी" value={`रु ${compact(invested)}`} tone="neutral" />
          <MobileStatCard label="चालू मूल्य" value={`रु ${compact(current)}`} tone="neutral" />
          <MobileStatCard label="नाफा/घाटा" value={`${pl >= 0 ? "+" : ""}रु ${compact(pl)}`} tone={pl >= 0 ? "up" : "down"} />
          <MobileStatCard label="प्रतिफल" value={pct(invested ? (pl / invested) * 100 : 0)} tone={pl >= 0 ? "up" : "down"} />
        </div>
      </div>

      {/* Add Holding Form */}
      {holdings.length > 0 || true && (
        <div className="mb-3 rounded-xl border border-border bg-surface p-3 shadow-sm">
          <div className="flex flex-wrap items-end gap-2 border-b border-border pb-2">
            <input
              value={addSymbol}
              onChange={(e) => setAddSymbol(e.target.value)}
              placeholder="प्रतीक (जस्तै: नबिल)"
              className="w-24 rounded border border-border bg-background px-2 py-1 text-xs outline-none focus:border-primary"
            />
            <input
              value={addQty}
              onChange={(e) => setAddQty(e.target.value.replace(/\D/g, ""))}
              placeholder="किट्टा"
              className="w-16 rounded border border-border bg-background px-2 py-1 text-xs outline-none focus:border-primary"
            />
            <input
              value={addPrice}
              onChange={(e) => setAddPrice(e.target.value.replace(/[^\d.]/g, ""))}
              placeholder="मूल्य"
              className="w-20 rounded border border-border bg-background px-2 py-1 text-xs outline-none focus:border-primary"
            />
            <button onClick={addLot} className="rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-text-inverse hover:bg-primary-700">थप्नुहोस्</button>
          </div>
        </div>
      )}

      {/* Holdings List */}
      <div className="mb-3">
        {holdings.length === 0 ? (
          <div className="py-10 text-center">
            <div className="text-4xl mb-2">💼</div>
            <p className="text-sm text-muted">कुनै होल्डिंग छैन</p>
            <p className="text-[9px] text-muted mt-1">माथि फारम भरेर थप्नुहोस्</p>
          </div>
        ) : (
          holdings.map((r) => (
            <div key={r.symbol} className="flex items-center justify-between gap-3 px-3 py-2.5 border-b border-border/50 hover:bg-surface-2 transition">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1">
                  <Link href={`/m/stock/${r.symbol}`} className="text-sm font-bold text-foreground">{r.symbol}</Link>
                </div>
                <div className="text-[9px] text-muted">
                  किट्टा {num(r.qty)} · औसत लागत {npr(r.wacc)}
                </div>
              </div>
              <div className="text-right">
                <div className={`text-xs font-bold tabular-nums ${changeClass(r.pl)}`}>
                  {r.pl >= 0 ? "+" : ""}{compact(r.pl)} ({pct(r.plPct)})
                </div>
                <div className="text-[9px] text-muted">{npr(r.ltp)}</div>
                <button
                  onClick={() => removeLot(lots.find((l) => l.symbol === r.symbol)?.id ?? "")}
                  className="text-[9px] text-down hover:underline"
                >
                  हटाउनुहोस्
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </MobileLayout>
  );
}