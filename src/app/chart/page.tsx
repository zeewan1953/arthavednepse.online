"use client";
import { Suspense } from "react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import NepseIndexBadge from "@/components/NepseIndexBadge";
import { normalizeSymbol } from "@/lib/tradingview/datafeed";

// The Charting Library is large. It is only fetched on this page, on the
// client, after the shell renders — never on the server and never in the
// dashboard bundle.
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
      {/* Start the 52 KB loader before React hydrates the chart component. */}
      <link rel="preload" as="script" href="/charting_library/charting_library.js" />
      <div className="fixed inset-0 z-[60] flex min-h-0 flex-col overflow-hidden bg-white">
        <TradingViewAdvancedChart symbol={symbol} interval={interval} headerBadge={<NepseIndexBadge inline />} />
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
