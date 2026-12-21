import { makeEnvelope, type DataStatus } from "./envelope";
import { scanMercury } from "@/lib/mercury/scanner";
import { analyzeVenus } from "@/lib/venus/smc";

export interface TechnicalResult {
  engine_outputs: { mercury: unknown; venus: unknown };
  smc_structure: string;
  mtf_alignment: string;
  invalidation: number | null;
  confidence: number;
  missing_timeframes: string[];
}

export function runTechnical(symbol: string, candles: any[] = []): TechnicalResult {
  let mercury: unknown = null;
  let venus: unknown = null;
  try { mercury = scanMercury(symbol, candles as any); } catch { mercury = null; }
  try { venus = analyzeVenus(symbol, candles as any); } catch { venus = null; }
  return {
    engine_outputs: { mercury, venus },
    smc_structure: Array.isArray(venus) && venus.length ? "AVAILABLE" : "UNKNOWN",
    mtf_alignment: "1D",
    invalidation: null,
    confidence: Array.isArray(mercury) && mercury.length ? 0.7 : 0.3,
    missing_timeframes: ["4H", "1H", "15m", "5m"],
  };
}

export function envelope(runId: string, key: string, r: TechnicalResult, dataStatus: DataStatus) {
  return makeEnvelope("agent04", runId, key, dataStatus, r, r.confidence, "OK");
}