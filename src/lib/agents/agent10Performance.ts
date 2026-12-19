import { makeEnvelope, type DataStatus } from "./envelope";

export interface PerfResult {
  strategy_metrics: Record<string, number>;
  walk_forward_summary: string;
  recommendations: { param: string; current: unknown; proposed: unknown; evidence: string; risks: string }[];
}

export function runPerformance(metrics: Record<string, number>): PerfResult {
  return { strategy_metrics: metrics, walk_forward_summary: "n/a", recommendations: [] };
}

export interface AttributionRow { engine_source: string; n: number; wins: number; win_rate: number; }
export function attributePerformance(rows: { engine_source?: string; outcome_class?: string }[]): AttributionRow[] {
  const map = new Map<string, { n: number; wins: number }>();
  for (const r of rows) {
    const k = r.engine_source ?? "UNKNOWN";
    const v = map.get(k) ?? { n: 0, wins: 0 };
    v.n++;
    if (r.outcome_class === "TP") v.wins++;
    map.set(k, v);
  }
  return [...map.entries()].map(([engine_source, v]) => ({ engine_source, n: v.n, wins: v.wins, win_rate: v.n ? v.wins / v.n : 0 }));
}

export function envelope(runId: string, key: string, r: PerfResult, dataStatus: DataStatus) {
  return makeEnvelope("agent10", runId, key, dataStatus, r, 0.6, "OK");
}