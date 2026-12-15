/**
 * Job state, scheduling and retry rules for the collection agent.
 *
 * Pure functions only: no database, no network, no timers. The agent module
 * and the tests both use these.
 */

import type { JobState, Schedule } from "./types";

const NPT_OFFSET_MIN = 5 * 60 + 45; // Asia/Kathmandu is UTC+05:45, no DST.

export function emptyState(sourceId: string): JobState {
  return {
    sourceId,
    status: "queued",
    lastRunAt: null,
    lastSuccessAt: null,
    nextRunAt: null,
    attempts: 0,
    consecutiveFailures: 0,
    lastError: null,
    lastDurationMs: null,
    lastRecordCount: 0,
    lastWrittenCount: 0,
    lastAccepted: 0,
    lastRejected: 0,
    lastDuplicates: 0,
    lastFetched: 0,
    lastDatasetDate: {},
    availability: null,
    lastHash: null,
    recentRuns: [],
  };
}

/** Minutes since midnight in Kathmandu. */
export function nptMinutes(now: number): number {
  const utc = new Date(now);
  const minutes = utc.getUTCHours() * 60 + utc.getUTCMinutes() + NPT_OFFSET_MIN;
  return ((minutes % 1440) + 1440) % 1440;
}

/** Next run time for one schedule, as epoch milliseconds. */
export function computeNextRun(schedule: Schedule, from: number): number {
  if (schedule.kind === "interval") {
    return from + Math.max(1, Math.round(schedule.minutes)) * 60_000;
  }
  const [h, m] = schedule.time.split(":").map(Number);
  const target = h * 60 + m;
  const nowMin = nptMinutes(from);
  let waitMin = target - nowMin;
  if (waitMin <= 0) waitMin += 1440;
  // Keep the same seconds-of-hour so a daily job does not drift.
  const base = from - (from % 60_000);
  return base + waitMin * 60_000;
}

export function isDue(state: JobState, schedule: Schedule, now: number): boolean {
  if (!state.nextRunAt) return true;
  return now >= state.nextRunAt;
}

/** Exponential backoff with a cap. Attempt 1 gives the base delay. */
export function nextBackoffMs(attempt: number, baseMs = 60_000, maxMs = 60 * 60_000): number {
  const safe = Math.max(1, Math.floor(attempt));
  return Math.min(baseMs * 2 ** (safe - 1), maxMs);
}

/** Runs kept for the rate cap window. */
export function pruneRuns(runs: number[], now: number, windowMs = 60 * 60_000): number[] {
  return runs.filter((t) => now - t < windowMs);
}

/** Respect the per-source minimum gap and hourly cap. */
export function rateLimitAllows(
  state: JobState,
  limit: { minIntervalMs: number; maxPerHour: number },
  now: number,
): { allowed: boolean; reason?: string } {
  const last = state.lastRunAt ?? 0;
  if (last && now - last < limit.minIntervalMs) {
    return { allowed: false, reason: `min gap ${limit.minIntervalMs}ms not reached` };
  }
  const recent = pruneRuns(state.recentRuns ?? [], now);
  if (recent.length >= limit.maxPerHour) {
    return { allowed: false, reason: `hourly cap ${limit.maxPerHour} reached` };
  }
  return { allowed: true };
}

/** A job is stale when its next run time passed long ago. */
export function isStale(state: JobState, now: number, graceMs = 15 * 60_000): boolean {
  if (!state.nextRunAt) return state.lastRunAt == null;
  return now - state.nextRunAt > graceMs;
}
