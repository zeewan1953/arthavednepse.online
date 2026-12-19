import { makeEnvelope, type DataStatus } from "./envelope";

export interface ScanCandidate {
  symbol: string; verified_price: number; trend: string; setup_type: string;
  entry_zone: [number, number]; invalidation: number; targets: number[];
  volume_confirm: boolean; evidence: string[]; data_ts: string;
}

export function runScanner(symbols: string[], prices: Record<string, number>, minTurnover: number = 0): ScanCandidate[] {
  // Lightweight: emit candidates for symbols with a price (Mercury integration point).
  return symbols
    .filter((s) => typeof prices[s] === "number" && prices[s] >= minTurnover)
    .map((s) => ({
      symbol: s,
      verified_price: prices[s],
      trend: "UNKNOWN",
      setup_type: "LEVEL",
      entry_zone: [prices[s] * 0.99, prices[s] * 1.01],
      invalidation: prices[s] * 0.97,
      targets: [prices[s] * 1.03, prices[s] * 1.06],
      volume_confirm: false,
      evidence: ["price_available"],
      data_ts: new Date().toISOString(),
    }));
}

export function envelope(runId: string, key: string, c: ScanCandidate[], dataStatus: DataStatus) {
  return makeEnvelope("agent01", runId, key, dataStatus, { candidates: c }, 0.5, "OK");
}