"use client";
import VenusSignalsPanel from "@/components/cosmic/VenusSignalsPanel";

export default function VenusEnginePage() {
  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4">
      <h1 className="text-xl font-bold text-white">VENUS Engine</h1>
      <VenusSignalsPanel symbol="ADBL" />
    </div>
  );
}
