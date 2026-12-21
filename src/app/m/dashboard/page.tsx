"use client";
import { useState, useEffect, useMemo } from "react";
import { usePoll } from "@/lib/useLive";
import MobileLayout from "@/components/mobile/MobileLayout";
import MobileStatCard from "@/components/mobile/MobileStatCard";
import MobileStockCard from "@/components/mobile/MobileStockCard";
import type { LiveMarketData } from "@/lib/types";
import { npr, compact, num } from "@/lib/format";
import Link from "next/link";

type Mover = { symbol: string; ltp: number; points: number; percentage: number };
type MoversResp = { gainers: Mover[]; losers: Mover[]; volume: Mover[] };

export default function MobileDashboard() {
  const [movers, setMovers] = useState<MoversResp | null>(null);

  const live = usePoll<{ data: LiveMarketData[]; count: number }>("/api/live", 30_000);
  const indices = usePoll<{ index: any[] }>("/api/indices", 60_000);

  useEffect(() => {
    const load = () => fetch("/api/movers").then((r) => (r.ok ? r.json() : null)).then(setMovers).catch(() => {});
    load();
    const id = setInterval(load, 60_000);
    return () => clearInterval(id);
  }, []);

  const nepse = indices.data?.index?.[0];
  const tickerStocks = live.data?.data ?? [];

  const signalLeaderboard = useMemo(() => {
    if (!tickerStocks.length) return [];
    return tickerStocks
      .filter((stock) => /\D/.test(stock.symbol) && stock.symbol.length <= 10 && !/^\d/.test(stock.symbol) && !stock.symbol.toUpperCase().includes("MF"))
      .map((stock) => {
        const pct = stock.percentageChange ?? 0;
        const volume = stock.totalTradeQuantity ?? 0;
        const avgVolume = tickerStocks.reduce((sum, s) => sum + (s.totalTradeQuantity ?? 0), 0) / tickerStocks.length;
        const volumeRatio = avgVolume > 0 ? volume / avgVolume : 1;
        return {
          symbol: stock.symbol,
          ltp: stock.lastTradedPrice ?? 0,
          momentumScore: Math.min(100, Math.max(-100, pct * 10)),
          orderFlow: pct > 2 ? "Buy Pressure" : pct < -2 ? "Sell Pressure" : "Neutral",
          changePercent: pct,
          volume,
        };
      })
      .sort((a, b) => b.momentumScore - a.momentumScore)
      .slice(0, 8);
  }, [tickerStocks]);

  const gainers = movers?.gainers ?? [];
  const losers = movers?.losers ?? [];

  return (
    <MobileLayout>
      <div className="mb-3">
        <MobileStatCard
          label="नेप्से इन्डेक्स"
          value={nepse ? npr(nepse.currentValue, 2) : "—"}
          sub={nepse ? `${nepse.change >= 0 ? "▲" : "▼"} ${Math.abs(nepse.change).toFixed(2)}` : "लोड हुँदैछ…"}
          tone={nepse ? (nepse.change >= 0 ? "up" : "down") : "neutral"}
        />
      </div>

      <div className="grid grid-cols-2 gap-2 mb-3">
        <MobileStatCard
          label="कारोबार"
          value={live.data ? compact(live.data.data.reduce((a, s) => a + s.totalTradeValue, 0) / 1e7) : "—"}
          sub={`${num(live.data?.data?.reduce((a, s) => a + s.totalTradeQuantity, 0) ?? 0)} किट्टा`}
        />
        <MobileStatCard
          label="लैग्दा/घट्दा"
          value={`${live.data?.data?.filter(s => s.percentageChange > 0).length ?? "—"} / ${live.data?.data?.filter(s => s.percentageChange < 0).length ?? "—"}`}
        />
      </div>

      {signalLeaderboard.length > 0 && (
        <div className="mb-3">
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-muted">सिग्नल लीडरबोर्ड</h3>
          </div>
          <div className="space-y-1">
            {signalLeaderboard.map((sig) => (
              <Link
                key={sig.symbol}
                href={`/m/stock/${sig.symbol}`}
                className="flex items-center justify-between gap-2 px-2 py-1.5 rounded border border-border hover:bg-surface-2 transition"
              >
                <div className="flex-1 min-w-0">
                  <span className="text-xs font-bold text-foreground">{sig.symbol}</span>
                  <span className="text-[9px] text-muted">{sig.changePercent >= 0 ? "+" : ""}{sig.changePercent.toFixed(1)}%</span>
                </div>
                <div className="text-right">
                  <span className="text-xs font-bold tabular-nums text-foreground">{npr(sig.ltp, 0)}</span>
                </div>
              </Link>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-2 mb-3">
        <div className="rounded-xl border border-border bg-surface p-2 shadow-sm">
          <div className="flex items-center gap-1 mb-1.5">
            <span className="text-[9px]">🚀</span>
            <span className="text-[9px] font-bold text-[#00cc44]">ब्रेकआउट (≥8%)</span>
          </div>
          <div className="space-y-0.5">
            {gainers.filter(g => g.percentage >= 8).slice(0, 5).map((g) => (
              <Link key={g.symbol} href={`/m/stock/${g.symbol}`} className="flex items-center justify-between gap-2 px-1 py-1 rounded hover:bg-surface-2 transition">
                <span className="text-xs font-bold text-foreground truncate">{g.symbol}</span>
                <span className={`text-[9px] font-bold text-[#00cc44] tabular-nums`}>+{g.percentage.toFixed(1)}%</span>
              </Link>
            ))}
          </div>
        </div>
      </div>

      <div className="mb-3">
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-muted">शीर्ष उतारचढ़ाव</h3>
          <Link href="/market" className="text-[10px] text-primary hover:underline">हेर्नुहोस् →</Link>
        </div>
        <div className="space-y-1">
          {gainers.slice(0, 5).map((m) => (
            <MobileStockCard key={m.symbol} symbol={m.symbol} ltp={m.ltp} change={m.points} />
          ))}
        </div>
      </div>
    </MobileLayout>
  );
}