import { makeEnvelope, type DataStatus } from "./envelope";

export interface HealingInput {
  bars: number; expectedBars: number; lastTs: string; nowTs: string;
  duplicates?: number; symbolMismatch?: boolean; spike?: boolean; dbSyncError?: boolean;
  volumeComplete?: boolean;
}

export interface HealingResult {
  feed_health: "OK" | "DEGRADED" | "FAILED";
  completeness_score: number;
  last_verified_ts: string;
  anomalies: string[];
  recovery_actions: string[];
  block_new_entries: boolean;
}

export function runHealing(input: HealingInput): HealingResult {
  const anomalies: string[] = [];
  const recovery: string[] = [];
  let completeness = input.expectedBars > 0 ? input.bars / input.expectedBars : 0;
  if (completeness < 0.95) { anomalies.push("missing_bars"); recovery.push("retry_fetch"); }
  const stale = (new Date(input.nowTs).getTime() - new Date(input.lastTs).getTime()) > 5 * 60 * 1000;
  if (stale) { anomalies.push("stale_feed"); recovery.push("mark_delayed"); }
  if ((input.duplicates ?? 0) > 0) { anomalies.push("duplicates"); recovery.push("dedup"); }
  if (input.symbolMismatch) { anomalies.push("symbol_mismatch"); recovery.push("remap"); }
  if (input.spike) { anomalies.push("abnormal_spike"); recovery.push("quarantine"); }
  if (input.volumeComplete === false) { anomalies.push("incomplete_volume"); recovery.push("refetch"); }
  if (input.dbSyncError) { anomalies.push("db_sync_error"); recovery.push("retry_sync"); }
  const block = completeness < 0.9 || stale || !!input.symbolMismatch || !!input.dbSyncError || !!input.spike;
  return {
    feed_health: block ? "DEGRADED" : "OK",
    completeness_score: completeness,
    last_verified_ts: input.lastTs,
    anomalies,
    recovery_actions: recovery,
    block_new_entries: block,
  };
}

export function dataStatusFromHealing(h: HealingResult): DataStatus {
  if (h.block_new_entries) return "DELAYED";
  if (h.completeness_score < 1) return "CACHED_NOT_LIVE";
  return "FRESH";
}

export function envelope(runId: string, key: string, r: HealingResult, dataStatus: DataStatus) {
  return makeEnvelope("agent06", runId, key, dataStatus, r, 0.9, r.block_new_entries ? "DEGRADED" : "OK");
}