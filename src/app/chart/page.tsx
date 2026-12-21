"use client";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import TradingChart from "@/components/level/TradingChart";

function ChartPageInner() {
  useSearchParams();

  // Use the new Level Trading chart everywhere. The old chart component stays
  // in the repo but is no longer rendered here.
  return (
    <div className="fixed inset-0 z-[60] flex flex-col overflow-hidden bg-[#131722]">
      <TradingChart />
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
