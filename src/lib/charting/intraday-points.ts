// Session-anchored intraday bucketing for the advanced chart route.
// All buckets here are anchored to the NEPSE session open (11:00 Asia/Kathmandu)
// using the shared intraday-calendar helpers, so 1/3/5/10/15/30/60m bars start
// on real session boundaries and never cross a day or fall outside trading hours.
import { aggregateRealIntraday, isNepseSessionMinute, sessionBucketStart } from "@/lib/charting/intraday-calendar";

export type SessionBar = { t: number; o: number; h: number; l: number; c: number; v: number | null };

/** Canonical index symbol: every NEPSE alias maps to "NEPSE INDEX". */
export function normalizeIndexSymbol(raw: string): string {
  const s = String(raw ?? "").trim().toUpperCase();
  if (s === "NEPSE" || s === "NEPSE:INDEX") return "NEPSE INDEX";
  return s;
}

/** Bucket price-only points ([epochSec, price]) into session-anchored candles. */
export function bucketPoints(points: Array<[number, number]>, minutes: number): SessionBar[] {
  const rows = points
    .filter(([t, value]) => Number.isFinite(t) && Number.isFinite(value) && value > 0 && isNepseSessionMinute(t))
    .map(([t, value]) => ({ ts: t, open: value, high: value, low: value, close: value, volume: null as number | null }));
  return aggregateRealIntraday(rows, minutes).map((b) => ({ t: b.t, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v }));
}

/** Re-bucket stored 1-minute candles into the requested session timeframe. */
export function bucketMinuteRows(
  rows: Array<{ ts: number; open: number; high: number; low: number; close: number; volume: number | null }>,
  minutes: number,
): SessionBar[] {
  return aggregateRealIntraday(rows, minutes).map((b) => ({ t: b.t, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v }));
}

/** True only when `t` is a valid session start for `minutes` in NEPSE hours. */
export function mergeIntradayCandles<T extends { ts: number }>(canonical: T[], legacy: T[]): T[] {
  const byTs = new Map<number, T>();
  for (const b of legacy) byTs.set(b.ts, b);
  for (const b of canonical) byTs.set(b.ts, b); // canonical wins on conflict
  return [...byTs.values()].sort((a, b) => a.ts - b.ts);
}

export function isSessionBucket(t: number, minutes: number): boolean {
  if (!isNepseSessionMinute(t)) return false;
  return sessionBucketStart(t, minutes) === t;
}
