"use client";
import Link from "next/link";
import { useState } from "react";
import { usePoll } from "@/lib/useLive";
import type { MarketStatus } from "@/lib/types";

export default function NewHeader() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const status = usePoll<MarketStatus>("/api/market-status", 30_000);
  const open = status.data?.isOpen?.toUpperCase() === "OPEN";

  return (
    <header className="border-b border-[#1a2536] bg-[#0f172a]/80 backdrop-blur-md sticky top-0 z-40">
      <div className="mx-auto max-w-[1400px] px-4 sm:px-6 py-2.5">
        <div className="flex items-center justify-between gap-3">
          {/* Left: Logo + Mobile Menu */}
          <div className="flex items-center gap-2">
            <button
              onClick={() => setSidebarOpen(!sidebarOpen)}
              className="md:hidden p-2 rounded-lg border border-[#222a3a] bg-[#0f172a] text-[#64748b] hover:text-text-inverse hover:border-[#00ff87]"
            >
              ☰
            </button>
            <Link href="/" className="flex items-center gap-1">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/arthaved-nepse-mark.webp" alt="Arthaved Nepse" height={32} style={{ height: 32, width: "auto" }} />
              <div className="flex flex-col">
                <span className="text-lg font-black tracking-tight">
                  <span className="text-[#22c55e]">ARTHAVED</span> <span className="text-[#60a5fa]">NEPSE</span>
                </span>
                <span className="text-[10px] text-[#64748b] uppercase tracking-wider">Smart Analytics · Better Decisions</span>
              </div>
            </Link>
          </div>

          {/* Center: Search */}
          <div className="flex-1 max-w-md">
            <div className="relative">
              <input
                type="text"
                placeholder="Search stock… (e.g. NABIL, NICA, etc.)"
                className="w-full px-4 py-2.5 rounded-xl border border-[#222a3a] bg-[#0f172a] text-sm text-text-inverse outline-none focus:border-[#00ff87] placeholder-[#64748b] transition-colors"
              />
              <button className="absolute right-3 top-2.5 text-[#64748b] hover:text-text-inverse">
                🔍
              </button>
            </div>
          </div>

          {/* Right: Status + Actions */}
          <div className="flex items-center gap-2">
            <span className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#00ff87]/10 text-[#00ff87] text-[10px] font-semibold border border-[#00ff87]/20">
              ● {open ? "Live Market" : "Market Closed"}
            </span>
            <span className="text-[10px] text-[#64748b] hidden sm:block">Mon, Dec 8, 2025 11:20:45</span>
            <button className="relative p-2 rounded-lg border border-[#222a3a] bg-[#0f172a] text-[#64748b] hover:text-text-inverse hover:border-[#00ff87]">
              🔔
              <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-[#ef4444] border-2 border-[#0f172a]" />
            </button>
            <button className="relative p-2 rounded-lg border border-[#222a3a] bg-[#0f172a] text-[#64748b] hover:text-text-inverse hover:border-[#00ff87]">
              <img src="https://api.dicebear.com/7.x/avataaars/svg?seed=Felix" alt="profile" className="w-7 h-7 rounded-full border border-[#222a3a]" />
            </button>
          </div>
        </div>
      </div>
    </header>
  );
}