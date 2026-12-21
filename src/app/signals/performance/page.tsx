"use client";
import CandlePatternScreener from "@/components/technical/CandlePatternScreener";

export default function SignalsPage() {
  return (
    <div className="mx-auto w-full max-w-[1200px] space-y-3 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <a href="/dashboard" className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface-2 px-2.5 py-1.5 text-[11px] font-bold text-foreground hover:border-[#d4af37]/60">
          ← ड्यासबोर्ड
        </a>
        <h1 className="flex items-center gap-2 text-base font-extrabold text-foreground">
          Candlestick Patterns
        </h1>
        <span className="text-xs text-muted">NEPSE शेयरहरूमा candlestick pattern स्क्रिनर</span>
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[1fr_360px]">
        <section aria-label="Info" className="rounded-xl border border-border bg-surface p-3 shadow-sm">
          <h2 className="text-sm font-bold text-foreground">Candlestick Pattern Screener</h2>
          <p className="mt-1 text-[11px] text-muted">
            दायाँ प्यानलमा pattern स्क्रिनर छ। Symbol छानेर pattern हेर्नुहोस्।
          </p>
        </section>
        <section aria-label="Candlestick Pattern" className="rounded-xl border border-border bg-surface p-3 shadow-sm">
          <CandlePatternScreener />
        </section>
      </div>
    </div>
  );
}
