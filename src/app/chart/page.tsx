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
    <div className="fixed inset-0 z-[60] flex flex-col bg-white text-foreground">
      <div className="flex min-h-0 flex-1 flex-col">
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
