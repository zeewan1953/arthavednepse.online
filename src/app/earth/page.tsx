"use client";
import PaperTradingDashboard from "@/components/cosmic/PaperTradingDashboard";
import ScannerSummaryPanel from "@/components/cosmic/ScannerSummaryPanel";
import AxionScannerPanel from "@/components/cosmic/AxionScannerPanel";
import WorkerHealthPanel from "@/components/cosmic/WorkerHealthPanel";
import ExecutiveConclusionPanel from "@/components/cosmic/ExecutiveConclusionPanel";
import MarketScanBoard from "@/components/cosmic/MarketScanBoard";
import SuitabilityPanel from "@/components/cosmic/SuitabilityPanel";

export default function EarthEnginePage() {
  return (
    <div className="mx-auto max-w-6xl space-y-4 p-4">
      <h1 className="text-xl font-bold text-white">EARTH Engine</h1>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        <ExecutiveConclusionPanel />
        <SuitabilityPanel />
        <AxionScannerPanel />
        <ScannerSummaryPanel />
        <MarketScanBoard />
        <PaperTradingDashboard />
        <WorkerHealthPanel />
      </div>
    </div>
  );
}