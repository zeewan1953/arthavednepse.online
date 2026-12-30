// Pure helpers shared by the index-day open repair and the intraday
// completeness check. No server-only imports, so tests can use them.

import { isNepseSessionMinute, type AggBar } from "@/lib/charting/intraday-calendar";

/** Compare "NEPSE Index" (index_daily) with "NEPSE INDEX" (intraday symbol). */
export function normalizeIndexKey(name: string): string {
  return String(name ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/**
 * A session that stopped early: the newest stored minute is more than two
 * minutes behind the clock while the session is still open. Two minutes of
 * slack covers a normal write delay and the forming minute.
 */
export function looksTruncated(lastMinuteTs: number | null | undefined, nowSec: number): boolean {
  if (!lastMinuteTs || !Number.isFinite(lastMinuteTs)) return true;
  if (!isNepseSessionMinute(nowSec)) return false;
  return lastMinuteTs < nowSec - 120;
}

/**
 * One unknown-volume minute makes its whole bucket unknown. A partial sum
 * would look like real traded volume, so the bucket reports null instead.
 */
export function nullifyUnknownVolume(bars: AggBar[], unknownBuckets: Set<number>): AggBar[] {
  if (!unknownBuckets.size) return bars;
  return bars.map((b) => (unknownBuckets.has(b.t) ? { ...b, v: null } : b));
}
