/**
 * Agent health and execution status.
 *
 * Pure rules: registry shape, job freshness, failure counts. The caller
 * supplies the registry and job states, so this is easy to test.
 */

import { isStale } from "./jobs";
import type { AgentHealth, JobState, RegistryFile } from "./types";

const DAY_MS = 24 * 60 * 60_000;

export function buildHealth(
  reg: RegistryFile | null,
  states: Record<string, JobState>,
  now: number,
  registryError: string | null = null,
): AgentHealth {
  const problems: string[] = [];
  const sources = reg?.sources ?? [];
  const managed = sources.filter((s) => s.managedBy === "agent");
  const enabled = managed.filter((s) => s.enabled);
  const list = Object.values(states);

  let ok = 0;
  let failed = 0;
  let stale = 0;
  let neverRun = 0;

  for (const state of list) {
    if (state.status === "ok") ok++;
    if (state.status === "failed") failed++;
    if (state.lastRunAt == null) neverRun++;
    else if (state.status === "ok" && isStale(state, now)) stale++;
  }

  if (registryError) problems.push(`registry: ${registryError}`);
  if (!reg) problems.push("registry file could not be loaded");
  for (const source of enabled) {
    const state = states[source.id];
    if (!state || state.lastRunAt == null) {
      problems.push(`${source.id}: never ran`);
      continue;
    }
    if (state.status === "failed") {
      problems.push(`${source.id}: last run failed (${state.consecutiveFailures} in a row)`);
    } else if (isStale(state, now, 2 * 60 * 60_000)) {
      problems.push(`${source.id}: no success for over 2 hours`);
    }
    if (state.lastSuccessAt && now - state.lastSuccessAt > DAY_MS) {
      problems.push(`${source.id}: data older than 1 day`);
    }
  }

  return {
    ok: problems.length === 0,
    checkedAt: new Date(now).toISOString(),
    registryOk: Boolean(reg) && !registryError,
    registryError,
    sources: { total: sources.length, enabled: enabled.length, managed: managed.length },
    jobs: { total: list.length, ok, failed, stale, neverRun },
    problems,
  };
}
