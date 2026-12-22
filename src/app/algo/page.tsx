"use client";
import StrategyDashboard from "@/components/technical/StrategyDashboard";

export default function AlgoPage() {
  return (
    <div className="mx-auto w-full max-w-[1400px] space-y-3 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <a
          href="/dashboard"
          className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface-2 px-2.5 py-1.5 text-[11px] font-bold text-foreground hover:border-[#d4af37]/60"
        >
          ← ड्यासबोर्ड
        </a>
        <div className="min-w-0">
          <h1 className="flex items-center gap-2 text-base font-extrabold text-foreground">Trade your strategy</h1>
          <p className="text-[11px] text-muted">
            दैनिक (1D) candles मा आधारित 10 strategy
          </p>
        </div>
      </div>
      <StrategyDashboard />
    </div>
  );
}