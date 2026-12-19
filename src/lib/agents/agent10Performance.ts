import { makeEnvelope, type DataStatus } from "./envelope";

export interface PerfResult {
  strategy_metrics: Record<string, number>;
  walk_forward_summary: string;
  recommendations: { param: string; current: unknown; proposed: unknown; evidence: string; risks: string }[];
}

export function runPerformance(metrics: Record<string, number>): PerfResult {
  return { strategy_metrics: metrics, walk_forward_summary: "n/a", recommendations: [] };
}

export function envelope(runId: string, key: string, r: PerfResult, dataStatus: DataStatus) {
  return makeEnvelope("agent10", runId, key, dataStatus, r, 0.6, "OK");
}