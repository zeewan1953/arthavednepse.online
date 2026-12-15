"use client";
import Link from "next/link";
import FloorsheetLiveToday from "@/components/floorsheet/FloorsheetLiveToday";

export default function FloorsheetLivePage() {
  return (
    <div className="min-h-screen bg-background">
      <main className="mx-auto max-w-[1600px] p-4 md:p-6">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-foreground">Floorsheet Live Today</h1>
            <p className="mt-1 text-sm text-muted">
              Contract number, stock symbol, buyer broker, seller broker, quantity, rate and amount —
              from the stored verified floorsheet. Data is not copied from any other website.
            </p>
          </div>
          <nav className="flex gap-2 text-xs">
            <Link href="/broker-analysis" className="rounded border border-border px-2.5 py-1.5 font-semibold text-foreground hover:border-primary">Broker Analysis</Link>
            <Link href="/floorsheet" className="rounded border border-border px-2.5 py-1.5 font-semibold text-foreground hover:border-primary">Broker Dashboard</Link>
            <Link href="/watchlist" className="rounded border border-border px-2.5 py-1.5 font-semibold text-foreground hover:border-primary">More (Watchlist)</Link>
          </nav>
        </div>
        <FloorsheetLiveToday />
      </main>
    </div>
  );
}
