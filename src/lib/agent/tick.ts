/**
 * One scheduler tick (step 4).
 *
 * Pure planning + an injectable run loop, so the tests can cover schedules,
 * missed runs, pause controls, caps, stale detection and notification failure
 * without a database or a network.
 *
 * Concurrency: jobs run one at a time inside a tick, and a tick itself is
 * protected by a lease in the route. A slow source can never start twice.
 */

import { isPaused, type ControlState } from "./control";
import { computeFreshness, failingSources } from "./freshness";
import { isDue } from "./jobs";
import { runnableSources } from "./registry";
import type { JobState, RegistryFile, RunOutcome, SourceDefinition } from "./types";

export type TickSkipReason = "paused" | "not-due" | "cap";

export type TickSkip = { id: string; reason: TickSkipReason };

export type TickPlan = { run: SourceDefinition[]; skipped: TickSkip[] };

/** Pick the jobs to run now. Order is the registry order (stable). */
export function planTick(
  reg: RegistryFile | null,
  states: Record<string, JobState>,
  control: ControlState,
  now: number,
  maxRuns = 3,
): TickPlan {
  const run: SourceDefinition[] = [];
  const skipped: TickSkip[] = [];
  const cap = Math.max(1, maxRuns);

  for (const source of runnableSources(reg ?? { version: 1, updatedAt: "", sources: [] })) {
    if (isPaused(control, source.id)) {
      skipped.push({ id: source.id, reason: "paused" });
      continue;
    }
    const state = states[source.id];
    if (state && !isDue(state, source.schedule, now)) {
      skipped.push({ id: source.id, reason: "not-due" });
      continue;
    }
    if (run.length >= cap) {
      skipped.push({ id: source.id, reason: "cap" });
      continue;
    }
    run.push(source);
  }
  return { run, skipped };
}

export type TickSummary = {
  ok: boolean;
  startedAt: number;
  durationMs: number;
  dryRun: boolean;
  ran: RunOutcome[];
  skipped: TickSkip[];
  stale: string[];
  failed: string[];
  notified: boolean;
  notifyError?: string;
  notes: string[];
};

export type TickDeps = {
  now: () => number;
  loadRegistry: () => Promise<RegistryFile>;
  getState: () => Promise<Record<string, JobState>>;
  runSource: (id: string, opts: { dryRun: boolean }) => Promise<RunOutcome>;
  /** Optional audit hook, e.g. a log row or a metrics sink. */
  onSummary?: (summary: TickSummary) => Promise<void>;
  /** Optional notifier. Never allowed to break the tick. */
  notify?: (summary: TickSummary) => Promise<{ sent: boolean; error?: string }>;
  minFailures?: number;
};

export type TickOptions = { dryRun: boolean; maxRuns?: number };

function failedOutcome(id: string, startedAt: number, error: string): RunOutcome {
  return {
    sourceId: id,
    status: "failed",
    startedAt,
    durationMs: 0,
    fetched: 0,
    accepted: 0,
    rejected: 0,
    duplicates: 0,
    written: 0,
    changed: false,
    error,
  };
}

export async function runTick(control: ControlState, deps: TickDeps, opts: TickOptions): Promise<TickSummary> {
  const startedAt = deps.now();
  const notes: string[] = [];

  if (control.pausedAll) {
    const summary: TickSummary = {
      ok: true,
      startedAt,
      durationMs: 0,
      dryRun: opts.dryRun,
      ran: [],
      skipped: [],
      stale: [],
      failed: [],
      notified: false,
      notes: ["all collections are paused by the administrator"],
    };
    await deps.onSummary?.(summary).catch(() => null);
    return summary;
  }

  let reg: RegistryFile | null = null;
  try {
    reg = await deps.loadRegistry();
  } catch (e) {
    notes.push(`registry load failed: ${(e as Error)?.message}`);
  }

  const before = await deps.getState();
  const plan = planTick(reg, before, control, startedAt, opts.maxRuns ?? 3);

  const ran: RunOutcome[] = [];
  for (const source of plan.run) {
    try {
      ran.push(await deps.runSource(source.id, { dryRun: opts.dryRun }));
    } catch (e) {
      ran.push(failedOutcome(source.id, startedAt, (e as Error)?.message ?? "run failed"));
    }
  }

  const after = await deps.getState();
  const stale = computeFreshness(reg, after, startedAt)
    .filter((row) => row.enabled && row.stale)
    .map((row) => row.sourceId);
  const failed = failingSources(after, deps.minFailures ?? 1);

  let notified = false;
  let notifyError: string | undefined;
  if ((failed.length || stale.length) && deps.notify) {
    const pending: TickSummary = {
      ok: false,
      startedAt,
      durationMs: deps.now() - startedAt,
      dryRun: opts.dryRun,
      ran,
      skipped: plan.skipped,
      stale,
      failed,
      notified: false,
      notes,
    };
    try {
      const result = await deps.notify(pending);
      notified = result.sent;
      notifyError = result.error;
    } catch (e) {
      notifyError = (e as Error)?.message ?? "notify failed";
    }
  }

  const summary: TickSummary = {
    ok: ran.every((r) => r.status !== "failed") && stale.length === 0,
    startedAt,
    durationMs: deps.now() - startedAt,
    dryRun: opts.dryRun,
    ran,
    skipped: plan.skipped,
    stale,
    failed,
    notified,
    notifyError,
    notes,
  };
  await deps.onSummary?.(summary).catch(() => null);
  return summary;
}
