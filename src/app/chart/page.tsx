"use client";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import TradingChart from "@/components/chart/TradingChart";

function ChartPageInner() {
  const params = useSearchParams();
  const urlSymbol = (params.get("symbol") ?? "").trim().toUpperCase();

  // Light full-screen chart: the same TradingChart used on the dashboard
  // (all real candles, symbol search, indicators, draw, compare, zoom/pan),
  // stretched to fill the screen instead of the small 150px dashboard box.
  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-white text-foreground">
      <div className="min-h-0 flex-1">
        <TradingChart initialSymbol={urlSymbol || undefined} fill />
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
