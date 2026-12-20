"use client";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import TradingChart from "@/components/level/TradingChart";

function ChartPageInner() {
  const params = useSearchParams();
  const urlSymbol = (params.get("symbol") ?? "").trim().toUpperCase();

  // Use the new Level Trading chart everywhere. The old chart component stays
  // in the repo but is no longer rendered here.
  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-[#050816] text-foreground overflow-hidden">
      <div className="pointer-events-none absolute inset-0 z-0" aria-hidden="true">
        <div className="absolute inset-0" style={{ background: "radial-gradient(ellipse at 50% 30%, rgba(56,189,248,0.08), transparent 60%), radial-gradient(ellipse at 80% 70%, rgba(124,58,237,0.08), transparent 60%)" }} />
        <div className="absolute inset-0 opacity-60" style={{ backgroundImage: "radial-gradient(1px 1px at 20% 30%, rgba(255,255,255,0.6), transparent), radial-gradient(1px 1px at 70% 60%, rgba(255,255,255,0.5), transparent), radial-gradient(1.5px 1.5px at 40% 80%, rgba(255,255,255,0.4), transparent), radial-gradient(1px 1px at 85% 20%, rgba(255,255,255,0.5), transparent)" }} />
      </div>
      <div className="relative z-10 flex min-h-0 flex-1 flex-col">
        <img src="/arthaved-nepse-logo.webp" alt="" aria-hidden="true" className="pointer-events-none absolute left-1/2 top-1/2 z-30 -translate-x-1/2 -translate-y-1/2 opacity-40" style={{ width: "55%", maxWidth: 480, filter: "drop-shadow(0 0 24px rgba(85,221,244,0.25))" }} />
        <TradingChart />
      </div>
    </div>
  );
}

export default function ChartPage() {
  return (
    <Suspense fallback={null}>
      <ChartPageInner />
    </Suspense>
  );
}
