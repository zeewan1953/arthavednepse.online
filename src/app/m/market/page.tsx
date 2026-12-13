"use client";
import { useState, useEffect } from "react";
import { usePoll } from "@/lib/useLive";
import type { LiveMarketData } from "@/lib/types";
import MobileLayout from "@/components/mobile/MobileLayout";
import MobileStatCard from "@/components/mobile/MobileStatCard";
import MobileStockCard from "@/components/mobile/MobileStockCard";
import { npr } from "@/lib/format";
import Link from "next/link";

export default function MobileMarket() {
  const [searchQuery, setSearchQuery] = useState("");
  const [showSearch, setShowSearch] = useState(false);

  const live = usePoll<{ data: LiveMarketData[]; count: number }>("/api/live", 30_000);

  const stocks = live.data?.data ?? [];
  const open = stocks.length > 0;

  const adv = stocks.filter((s) => s.percentageChange > 0).length;
  const dec = stocks.filter((s) => s.percentageChange < 0).length;
  const unc = stocks.filter((s) => s.percentageChange === 0).length;
  const totalVol = stocks.reduce((sum, s) => sum + s.totalTradeQuantity, 0);
  const totalVal = stocks.reduce((sum, s) => sum + s.totalTradeValue, 0);

  const filteredStocks = stocks.filter((s) =>
    s.symbol.toLowerCase().includes(searchQuery.toLowerCase()) ||
    (s.securityName || "").toLowerCase().includes(searchQuery.toLowerCase())
  ).slice(0, 50);

  return (
    <MobileLayout>
      <div className="mb-3">
        <div className="flex items-center justify-between mb-2">
          <h1 className="text-sm font-bold text-foreground">लाइव बजार</h1>
          <button
            onClick={() => setShowSearch(!showSearch)}
            className="text-[10px] text-primary hover:underline font-semibold"
          >
            {showSearch ? "रद्द" : "खोज्नुहोस्"}
          </button>
        </div>

        {/* Search Bar */}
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
          </div>
        )}

        {/* Stats */}
        <div className="grid grid-cols-2 gap-2 mb-3">
          <MobileStatCard
            label="कारोबार रु."
            value={npr(totalVal / 1e7, 2)}
            sub={`${open ? "लाइव" : "स्थिर"} · ${totalVol.toLocaleString()} किट्टा`}
          />
          <MobileStatCard
            label="अघि / घटि / स्थिर"
            value={`${adv} / ${dec} / ${unc}`}
            sub={`${stocks.length} कम्पनी`}
          />
        </div>
      </div>

      {/* Stock List */}
      <div className="space-y-0">
        {filteredStocks.length === 0 ? (
          <div className="py-12 text-center">
            <div className="text-4xl mb-2">🔍</div>
            <p className="text-sm text-muted">कुनै कम्पनी फेला परेन</p>
          </div>
        ) : (
          filteredStocks.map((s) => (
            <MobileStockCard
              key={s.symbol}
              symbol={s.symbol}
              name={s.securityName}
              ltp={s.lastTradedPrice ?? 0}
              change={s.percentageChange ?? 0}
              volume={s.totalTradeQuantity ?? 0}
            />
          ))
        )}
      </div>

      <div className="mt-3 text-center text-[9px] text-muted">
        {stocks.length} शेयर · हरेक ३० सेकेन्डमा अपडेट
      </div>
    </MobileLayout>
  );
}