"use client";
import { useState, useEffect } from "react";
import { usePoll, usePersistentPoll } from "@/lib/useLive";
import type { LiveMarketData } from "@/lib/types";
import MarketPanel, { type MarketAllRow } from "@/components/MarketPanel";

type MarketAllResp = {
  data: MarketAllRow[];
  liveCount: number;
  shownCount: number;
  hiddenCount: number;
  hiddenByKind: Record<string, number>;
  universeTotal: number;
  total: number;
  count?: number;
};

export default function MarketPage() {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);

  // 177 KB per response: 2 s polling sent ~88 copies a minute to every tab.
  // The source updates every 30 s, so 15 s is enough; the dashboard still uses
  // the socket for tick-level changes.
  const live = usePersistentPoll<{ data: LiveMarketData[]; count: number }>("/api/live", 15_000);
  const all = usePoll<MarketAllResp>("/api/market-all", 60_000);

  const allData = all.data?.data;
  const shownCount = all.data?.shownCount ?? allData?.length ?? live.data?.count ?? 0;
  const hiddenCount = all.data?.hiddenCount ?? 0;
  const universeTotal = all.data?.universeTotal ?? shownCount + hiddenCount;
  const liveToday = all.data?.liveCount ?? live.data?.count ?? 0;

  return (
    <div className="mx-auto w-full max-w-[1440px] px-2 sm:px-4 py-3 sm:py-5">
      <div className="mb-3 sm:mb-4 flex flex-wrap items-end justify-between gap-2 px-1">
        <div>
          <h1 className="text-base sm:text-lg font-black text-foreground">Live Market</h1>
          <p className="text-[11px] text-muted">
            Only symbols with a value are shown. “Live” = traded today. “Last close” = last saved DB close.
          </p>
        </div>
        <span className="text-[10px] sm:text-xs text-muted font-medium">
          {all.data || live.data
            ? `${shownCount} shown · ${hiddenCount} hidden (no value) · ${universeTotal} listed · ${liveToday} live today`
            : "Loading..."}
        </span>
      </div>
      <MarketPanel
        liveData={live.data?.data}
        allData={allData}
        liveCount={all.data?.liveCount}
        hiddenCount={all.data?.hiddenCount}
        hiddenByKind={all.data?.hiddenByKind}
        universeTotal={all.data?.universeTotal}
        mounted={mounted}
      />
    </div>
  );
}
