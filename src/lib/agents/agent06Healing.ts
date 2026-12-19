import { makeEnvelope, type DataStatus } from "./envelope";

export interface HealingResult {
  feed_health: "OK" | "DEGRADED" | "FAILED";
  completeness_score: number;
  last_verified_ts: string;
  anomalies: string[];
  recovery_actions: string[];
  block_new_entries: boolean;
}

export function runHealing(input: {
  bars: number; expectedBars: number; lastTs: string; nowTs: string;
}): HealingResult {
  const anomalies: string[] = [];
  const recovery: string[] = [];
  let completeness = input.expectedBars > 0 ? input.bars / input.expectedBars : 0;
  if (completeness < 0.95) { anomalies.push("missing_bars"); recovery.push("retry_fetch"); }
  const stale = (new Date(input.nowTs).getTime() - new Date(input.lastTs).getTime()) > 5 * 60 * 1000;
  if (stale) { anomalies.push("stale_feed"); recovery.push("mark_delayed"); }
  const block = completeness < 0.9 || stale;
  return {
    feed_health: block ? "DEGRADED" : "OK",
    completeness_score: completeness,
    last_verified_ts: input.lastTs,
    anomalies,
    recovery_actions: recovery,
    block_new_entries: block,
  };
}

export function envelope(runId: string, key: string, r: HealingResult, dataStatus: DataStatus) {
  return makeEnvelope("agent06", runId, key, dataStatus, r, 0.9, r.block_new_entries ? "DEGRADED" : "OK");
}