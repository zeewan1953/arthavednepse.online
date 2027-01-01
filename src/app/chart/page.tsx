"use client";
import { Suspense } from "react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { normalizeSymbol } from "@/lib/tradingview/datafeed";

const TradingViewAdvancedChart = dynamic(
  () => import("@/components/chart/TradingViewAdvancedChart"),
  {
    ssr: false,
    loading: () => (
      <div className="fixed inset-0 z-[60] grid place-items-center bg-white">
        <p className="text-xs font-medium text-slate-500">Loading chart…</p>
      </div>
    ),
  },
);

const RESOLUTIONS = new Set(["1", "2", "3", "5", "10", "15", "30", "45", "60", "1D", "1W", "1M"]);

function ChartPageInner() {
  const params = useSearchParams();
  const rawSymbol = params.get("symbol") || "NEPSE INDEX";
  const symbol = normalizeSymbol(decodeURIComponent(rawSymbol));
  const rawInterval = (params.get("interval") || params.get("resolution") || "1D").toUpperCase();
  const interval = RESOLUTIONS.has(rawInterval) ? rawInterval : "1D";

  return (
    <>
      <link rel="preload" as="script" href="/charting_library/charting_library.js" />
      <div className="fixed inset-0 z-[60] flex min-h-0 overflow-hidden bg-white">
        <div className="relative min-h-0 flex-1">
          <TradingViewAdvancedChart symbol={symbol} interval={interval} />
        </div>
      </div>
    </>
  );
}

export default function ChartPage() {
  return (
    <Suspense
      fallback={
        <div className="fixed inset-0 z-[60] grid place-items-center bg-white">
          <p className="text-xs font-medium text-slate-500">Loading chart…</p>
        </div>
      }
    >
      <ChartPageInner />
    </Suspense>
  );
}
