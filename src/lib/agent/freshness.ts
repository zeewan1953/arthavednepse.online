/**
 * Freshness and availability report (step 4).
 *
 * Pure rules over the registry and job state. Nothing is fetched here.
 */

import type { JobState, RegistryFile, Schedule, SourceDefinition } from "./types";

export type FreshnessRow = {
  sourceId: string;
  name: string;
  enabled: boolean;
  expectedEveryMs: number;
  lastRunAt: number | null;
  lastSuccessAt: number | null;
  ageMs: number | null;
  ageHours: number | null;
  stale: boolean;
  lastError: string | null;
  availability: JobState["availability"];
  datasetDates: Record<string, string>;
};

export function expectedEveryMs(schedule: Schedule): number {
  return schedule.kind === "interval" ? Math.max(1, schedule.minutes) * 60_000 : 24 * 60 * 60_000;
}

/**
 * A source is stale when its last success is older than twice its schedule,
 * with a 15 minute floor so short intervals do not cry wolf during one retry.
 */
export function computeFreshness(
  reg: RegistryFile | null,
  states: Record<string, JobState>,
  now: number,
): FreshnessRow[] {
  const sources: SourceDefinition[] = reg?.sources ?? [];
  return sources
    .filter((s) => s.managedBy === "agent")
    .map((source) => {
      const state = states[source.id];
      const every = expectedEveryMs(source.schedule);
      const lastSuccessAt = state?.lastSuccessAt ?? null;
      const ageMs = lastSuccessAt == null ? null : Math.max(0, now - lastSuccessAt);
      const limit = Math.max(every * 2, 15 * 60_000);
      return {
        sourceId: source.id,
        name: source.name,
        enabled: source.enabled,
        expectedEveryMs: every,
        lastRunAt: state?.lastRunAt ?? null,
        lastSuccessAt,
        ageMs,
        ageHours: ageMs == null ? null : Math.round((ageMs / 3_600_000) * 100) / 100,
        stale: !source.enabled ? false : ageMs == null ? true : ageMs > limit,
        lastError: state?.lastError ?? null,
        availability: state?.availability ?? null,
        datasetDates: state?.lastDatasetDate ?? {},
      };
    });
}

/** Sources whose last run failed, for the notification summary. */
export function failingSources(states: Record<string, JobState>, minFailures = 1): string[] {
  return Object.values(states)
    .filter((s) => s.status === "failed" && (s.consecutiveFailures ?? 0) >= minFailures)
    .map((s) => s.sourceId);
}
