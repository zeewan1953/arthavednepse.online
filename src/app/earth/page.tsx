"use client";
import PaperTradingDashboard from "@/components/cosmic/PaperTradingDashboard";
import ScannerSummaryPanel from "@/components/cosmic/ScannerSummaryPanel";
import WorkerHealthPanel from "@/components/cosmic/WorkerHealthPanel";

export default function EarthEnginePage() {
  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4">
      <h1 className="text-xl font-bold text-white">EARTH Engine</h1>
      <ScannerSummaryPanel />
      <PaperTradingDashboard />
      <WorkerHealthPanel />
    </div>
  );
}
