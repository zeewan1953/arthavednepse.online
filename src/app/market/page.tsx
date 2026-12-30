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
  const live = usePersistentPoll<{ data: LiveMarketData[]; count: number }>("/api/live", 10_000);
  const all = usePoll<MarketAllResp>("/api/market-all", 30_000);

  const allData = all.data?.data;
  const shownCount = all.data?.shownCount ?? allData?.length ?? live.data?.count ?? 0;
  const hiddenCount = all.data?.hiddenCount ?? 0;
  const universeTotal = all.data?.universeTotal ?? shownCount + hiddenCount;
  const liveToday = all.data?.liveCount ?? live.data?.count ?? 0;

  return (
    <div className="w-full px-2 py-3">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-gradient-to-r from-[#EEF3FF] via-white to-[#F4FBF7] px-3 py-2.5">
        <div>
          <h1 className="flex items-center gap-2 text-base font-black text-foreground">
            <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
            Live Market
          </h1>
          <p className="text-[11px] text-muted">
            Auto-refreshes every 10s. “Live” = traded today. “Last close” = last saved DB close.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-semibold">
          <span className="rounded-full border border-border bg-white px-2 py-0.5 text-foreground">{shownCount} shown</span>
          <span className="rounded-full border border-border bg-white px-2 py-0.5 text-muted">{universeTotal} listed</span>
          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-emerald-700">{liveToday} live today</span>
          <span className="rounded-full border border-border bg-white px-2 py-0.5 text-muted">{hiddenCount} hidden</span>
        </div>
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
