"use client";
import MercurySignalsPanel from "@/components/cosmic/MercurySignalsPanel";

export default function MercuryEnginePage() {
  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4">
      <h1 className="text-xl font-bold text-white">MERCURY Engine</h1>
      <MercurySignalsPanel symbol="ADBL" />
    </div>
  );
}
