"use client";
import Link from "next/link";
import { useState } from "react";
import { usePoll, usePersistentPoll } from "@/lib/useLive";
import type { MarketStatus, NepseIndex, LiveMarketData } from "@/lib/types";
import { npr, num } from "@/lib/format";
import { Logo } from "@/components/Logo";
import StockSearchPopup from "@/components/StockSearchPopup";
import NotificationBell from "@/components/NotificationBell";

const Icon = ({ d, size = 16, cls = "" }: { d: string; size?: number; cls?: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={cls}>
    <path d={d} />
  </svg>
);

const menuIcon = "M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6";
const searchIcon = "M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z";
const bellIcon = "M18 8A6 6 0 006 8c0 7-3 9-3 9h18s-3-2-3-9";
const clockIcon = "M12 2v4m0 20v-4M4 12h4m20 0h-4M2 12a10 10 0 1020 0A10 10 0 002 12z";

export default function MobileHeader() {
  const [menuOpen, setMenuOpen] = useState(false);

  const status = usePoll<MarketStatus>("/api/market-status", 30_000);
  const indices = usePoll<{ index: NepseIndex[] }>("/api/indices", 5_000);
  const live = usePersistentPoll<{ data: LiveMarketData[]; count: number }>("/api/live", 5_000);

  const nepse = indices.data?.index?.find((i) => i.index === "NEPSE Index");
  const open = status.data?.isOpen?.toUpperCase() === "OPEN";

  const adv = live.data?.data?.filter((s) => s.percentageChange > 0).length ?? 0;
  const dec = live.data?.data?.filter((s) => s.percentageChange < 0).length ?? 0;

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-border bg-surface">
        {/* Top Bar: Logo + Market Stats + Actions */}
        <div className="flex items-center justify-between gap-2 px-3 py-2">
          <Link href="/" className="flex items-center gap-2">
            <Logo size={24} />
          </Link>

          <div className="flex items-center gap-1.5 shrink-0">
            <StockSearchPopup />
            <NotificationBell />
            <button
              onClick={() => setMenuOpen(!menuOpen)}
              className="h-8 w-8 rounded-lg border border-border bg-background flex items-center justify-center hover:bg-surface-2"
            >
              <Icon d={menuIcon} size={18} />
            </button>
          </div>
        </div>

        {/* Market Stats Bar */}
        <div className="border-t border-b border-border bg-background px-3 py-1.5 overflow-x-hidden whitespace-nowrap">
          <div className="inline-block animate-marquee">
            <span className="flex items-center gap-1 text-[10px] sm:text-xs font-semibold tabular-nums">
              <span className="text-muted">नेप्से</span>
              <span className="text-xl font-bold text-foreground">{npr(nepse?.currentValue ?? 0)}</span>
              <span className={`text-xs font-bold ${(nepse?.perChange ?? 0) >= 0 ? "text-up" : "text-down"}`}>
                {nepse ? `${nepse.perChange >= 0 ? "+" : ""}${nepse.perChange.toFixed(2)}%` : "—"}
              </span>
              <span className="text-muted mx-2">|</span>
              <span className="text-muted">अघि</span>
              <span className="font-bold text-up">{adv}</span>
              <span className="text-muted mx-1">घटी</span>
              <span className="font-bold text-down">{dec}</span>
              <span className="text-muted mx-2">|</span>
              <span className="text-muted">स्थिति</span>
              <span className={`font-bold ${open ? "text-up" : "text-down"}`}>
                {open ? "खुला" : "बन्द"}
              </span>
              {/* Duplicate for seamless marquee */}
              <span className="flex items-center gap-1 text-[10px] sm:text-xs font-semibold tabular-nums">
                <span className="text-muted">नेप्से</span>
                <span className="text-xl font-bold text-foreground">{npr(nepse?.currentValue ?? 0)}</span>
                <span className={`text-xs font-bold ${(nepse?.perChange ?? 0) >= 0 ? "text-up" : "text-down"}`}>
                  {nepse ? `${nepse.perChange >= 0 ? "+" : ""}${nepse.perChange.toFixed(2)}%` : "—"}
                </span>
                <span className="text-muted mx-2">|</span>
                <span className="text-muted">अघि</span>
                <span className="font-bold text-up">{adv}</span>
                <span className="text-muted mx-1">घटी</span>
                <span className="font-bold text-down">{dec}</span>
                <span className="text-muted mx-2">|</span>
                <span className="text-muted">स्थिति</span>
                <span className={`font-bold ${open ? "text-up" : "text-down"}`}>
                  {open ? "खुला" : "बन्द"}
                </span>
              </span>
            </span>
          </div>
        </div>
      </header>

      {/* Mobile Menu Overlay */}
      {menuOpen && (
        <div className="fixed inset-0 z-[50] bg-background/60 backdrop-blur-sm" onClick={() => setMenuOpen(false)} />
      )}
    </>
  );
}