"use client";
import CandlePatternScreener from "@/components/technical/CandlePatternScreener";

export default function SignalsPage() {
  return (
    <div className="mx-auto w-full max-w-[1100px] space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <a href="/dashboard" className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface-2 px-2.5 py-1.5 text-[11px] font-bold text-foreground hover:border-[#d4af37]/60">
          ← ड्यासबोर्ड
        </a>
        <h1 className="flex items-center gap-2 text-base font-extrabold text-foreground">
          Candlestick Patterns
        </h1>
        <span className="text-xs text-muted">NEPSE शेयरहरूमा candlestick pattern स्क्रिनर</span>
      </div>
      <section aria-label="Candlestick Pattern" className="rounded-xl border border-border bg-surface p-3 shadow-sm">
        <CandlePatternScreener />
      </section>
    </div>
  );
}
