import { makeEnvelope, type DataStatus } from "./envelope";

export interface TechnicalResult {
  engine_outputs: { mercury: unknown; venus: unknown };
  smc_structure: string;
  mtf_alignment: string;
  invalidation: number | null;
  confidence: number;
  missing_timeframes: string[];
}

export function runTechnical(mercury: unknown, venus: unknown): TechnicalResult {
  return {
    engine_outputs: { mercury, venus },
    smc_structure: "UNKNOWN",
    mtf_alignment: "UNKNOWN",
    invalidation: null,
    confidence: 0.5,
    missing_timeframes: ["4H", "1H", "15m", "5m"],
  };
}

export function envelope(runId: string, key: string, r: TechnicalResult, dataStatus: DataStatus) {
  return makeEnvelope("agent04", runId, key, dataStatus, r, r.confidence, "OK");
}