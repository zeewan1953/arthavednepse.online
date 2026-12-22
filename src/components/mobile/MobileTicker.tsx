"use client";
import Link from "next/link";
import { usePersistentPoll } from "@/lib/useLive";
import type { LiveMarketData } from "@/lib/types";
import { npr } from "@/lib/format";

export default function MobileTicker() {
  const live = usePersistentPoll<{ data: LiveMarketData[]; count: number }>("/api/live", 5_000);

  const stocks = live.data?.data ?? [];

  if (stocks.length === 0) {
    return (
      <div className="flex h-10 items-center overflow-hidden border-b border-border bg-surface-2 px-3">
        <span className="whitespace-nowrap text-[13px] text-muted">
          बजारको तथ्याङ्क लोड हुँदैछ…
        </span>
      </div>
    );
  }

  const ticks = stocks
    .filter((s) => s.lastTradedPrice > 0)
    .slice(0, 12)
    .map((s) => ({
      symbol: s.symbol,
      price: npr(s.lastTradedPrice ?? 0),
      change: s.percentageChange ?? 0,
    }));

  return (
    <div className="relative h-10 overflow-hidden border-b border-border bg-surface-2">
      <div className="ticker-scroll flex h-10 w-max items-center whitespace-nowrap">
        {[...ticks, ...ticks].map((t, i) => (
          <Link
            key={i}
            href={`/stock/${t.symbol}`}
            className="inline-flex items-center gap-1.5 px-3 text-[13px]"
          >
            <span className="font-bold tracking-tight text-foreground">{t.symbol}</span>
            <span className="font-semibold tabular-nums text-foreground">{t.price}</span>
            <span className={`inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[11px] font-bold tabular-nums ${t.change >= 0 ? "bg-up-bg text-up" : "bg-down-bg text-down"}`}>
              {t.change >= 0 ? "\u25b2" : "\u25bc"}{Math.abs(t.change).toFixed(2)}
            </span>
            <span className="ml-2 h-4 w-px bg-border" />
          </Link>
        ))}
      </div>
      <style jsx>{`
        .ticker-scroll {
          animation: tickerSlide 38s linear infinite;
        }
        .ticker-scroll:active { animation-play-state: paused; }
        @keyframes tickerSlide {
          0% { transform: translateX(0); }
          100% { transform: translateX(-50%); }
        }
      `}</style>
    </div>
  );
}