"use client";
import CandlePatternScreener from "@/components/technical/CandlePatternScreener";
import IndicatorDashboard from "@/components/technical/IndicatorDashboard";

export default function SignalsPage() {
  return (
    <div className="mx-auto w-full max-w-[1400px] space-y-3 p-3">
      {/* ── Page head ── */}
      <div className="flex flex-wrap items-center gap-2">
        <a
          href="/dashboard"
          className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface-2 px-2.5 py-1.5 text-[11px] font-bold text-foreground hover:border-[#d4af37]/60"
        >
          ← ड्यासबोर्ड
        </a>
        <div className="min-w-0">
          <h1 className="flex items-center gap-2 text-base font-extrabold text-foreground">Signals</h1>
          <p className="text-[11px] text-muted">
            दैनिक (1D) candles मा आधारित 50 indicator र candlestick pattern
          </p>
        </div>
      </div>

      {/*
        Phones: indicators first, candlestick patterns below.
        Large screens: indicators on the left, candlestick patterns on the right.
      */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,430px)_minmax(0,1fr)] lg:items-start">
        <div className="min-w-0">
          <IndicatorDashboard />
        </div>
        <div className="min-w-0">
          <CandlePatternScreener />
        </div>
      </div>
    </div>
  );
}
