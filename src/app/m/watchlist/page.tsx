"use client";
import { useState, useEffect } from "react";
import { usePoll } from "@/lib/useLive";
import type { LiveMarketData } from "@/lib/types";
import MobileLayout from "@/components/mobile/MobileLayout";
import MobileStockCard from "@/components/mobile/MobileStockCard";
import Link from "next/link";
import FloorsheetLiveToday from "@/components/floorsheet/FloorsheetLiveToday";

type WatchlistStock = { symbol: string; addedAt: string };

export default function MobileWatchlist() {
  const [watchlist, setWatchlist] = useState<WatchlistStock[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const raw = localStorage.getItem("watchlist");
      return raw ? JSON.parse(raw) : [];
    } catch { return []; }
  });
  const [searchQuery, setSearchQuery] = useState("");
  const [showSearch, setShowSearch] = useState(false);

  const live = usePoll<{ data: LiveMarketData[]; count: number }>("/api/live", 30_000);

  useEffect(() => {
    if (typeof window !== "undefined") localStorage.setItem("watchlist", JSON.stringify(watchlist));
  }, [watchlist]);

  const watchlistData = live.data?.data.filter((d) =>
    watchlist.some((w) => w.symbol === d.symbol)
  ) || [];

  const searchResults = live.data?.data.filter((d) => {
    const matchesSearch = d.symbol.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (d.securityName || "").toLowerCase().includes(searchQuery.toLowerCase());
    const notInWatchlist = !watchlist.find((w) => w.symbol === d.symbol);
    return matchesSearch && notInWatchlist && !/\d/.test(d.symbol);
  }).slice(0, 10) || [];

  const addToWatchlist = (symbol: string) => {
    if (!watchlist.find((s) => s.symbol === symbol)) {
      setWatchlist([...watchlist, { symbol, addedAt: new Date().toISOString() }]);
      setSearchQuery("");
      setShowSearch(false);
    }
  };

  const removeFromWatchlist = (symbol: string) => {
    setWatchlist(watchlist.filter((w) => w.symbol !== symbol));
  };

  return (
    <MobileLayout>
      <div className="mb-3">
        <div className="flex items-center justify-between mb-2">
          <h1 className="text-sm font-bold text-foreground">घडी सूची</h1>
          <button
            onClick={() => setShowSearch(!showSearch)}
            className="text-[10px] text-primary hover:underline font-semibold"
          >
            {showSearch ? "रद्द" : "+ थप्नुहोस्"}
          </button>
        </div>

        {showSearch && (
          <div className="mb-3 rounded-lg border border-border bg-background p-2">
            <input
              type="text"
              placeholder="प्रतीक वा नामद्वारा खोज्नुहोस्..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full px-3 py-1.5 rounded border border-border bg-surface text-sm outline-none focus:border-primary"
              autoFocus
            />
            {searchQuery && searchResults.length > 0 && (
              <div className="mt-2 space-y-1">
                {searchResults.map((s) => (
                  <div
                    key={s.symbol}
                    className="flex items-center justify-between gap-2 px-2 py-1.5 rounded border border-border hover:bg-surface-2 transition"
                    onClick={() => addToWatchlist(s.symbol)}
                  >
                    <span className="text-xs font-bold text-foreground">{s.symbol}</span>
                    <button className="rounded bg-primary px-2 py-0.5 text-[9px] font-semibold text-text-inverse">थप्नुहोस्</button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {watchlist.length === 0 ? (
        <div className="py-12 text-center">
          <div className="text-4xl mb-2">⭐</div>
          <h2 className="text-sm font-bold text-foreground mb-1">तपाईंको घडी सूची खाली छ</h2>
          <p className="text-[9px] text-muted mb-3">शेयरहरू थपेर ट्र्याक गर्नुहोस्</p>
          <button
            onClick={() => setShowSearch(true)}
            className="inline-block rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-text-inverse hover:bg-primary-700"
          >
            पहिलो शेयर थप्नुहोस्
          </button>
        </div>
      ) : (
        <div className="space-y-0">
          {watchlistData.map((stock) => (
            <MobileStockCard
              key={stock.symbol}
              symbol={stock.symbol}
              name={stock.securityName}
              ltp={stock.lastTradedPrice ?? 0}
              change={stock.percentageChange ?? 0}
              volume={stock.totalTradeQuantity ?? 0}
            />
          ))}
          {watchlist
            .filter((w) => !watchlistData.find((d) => d.symbol === w.symbol))
            .map((w) => (
              <div
                key={w.symbol}
                className="flex items-center justify-between gap-3 px-3 py-2.5 border-b border-border/50 opacity-50"
              >
                <span className="text-xs font-bold text-foreground">{w.symbol}</span>
                <div className="text-right">
                  <span className="text-[9px] text-muted">तथ्याङ्क छैन</span>
                  <button
                    onClick={() => removeFromWatchlist(w.symbol)}
                    className="text-[9px] text-down hover:underline"
                  >
                    हटाउनुहोस्
                  </button>
                </div>
              </div>
            ))}
        </div>
      )}

      <div className="mt-4">
        <FloorsheetLiveToday compact />
      </div>

      <div className="mt-3 text-center text-[9px] text-muted">
        {watchlist.length} शेयर · हरेक ३० सेकेन्डमा अपडेट
      </div>
    </MobileLayout>
  );
}