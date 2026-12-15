/**
 * Data Collection Agent — core (step 1).
 *
 * One module, one job: read the source registry, run due collection jobs,
 * validate the result, take a lease, and write only through the existing
 * writers. It never runs a source that an older collector owns.
 *
 * Safety rules built in:
 *  - dry run by default when called from the admin route (no write);
 *  - a lease stops two runs of the same source at once;
 *  - no bar write while the NEPSE session is open (live-sync owns that time);
 *  - unchanged batches (same hash) are skipped, so a repeated run is cheap;
 *  - every failure is retried with backoff, then logged.
 */

import { buildHealth } from "./health";
import { computeNextRun, emptyState, isDue, nextBackoffMs, pruneRuns, rateLimitAllows } from "./jobs";
import { runnableSources } from "./registry";
import type { AgentDeps, AgentHealth, JobState, RunOutcome, SourceDefinition } from "./types";
import { batchHash, validateBatch } from "./validate";

export type RunOptions = {
  /** Ignore the schedule, the rate cap, the market guard and the hash. */
  force?: boolean;
  /** Extract and validate, but write nothing. */
  dryRun?: boolean;
};

function outcome(sourceId: string, patch: Partial<RunOutcome> = {}): RunOutcome {
  return {
    sourceId,
    status: "failed",
    startedAt: Date.now(),
    durationMs: 0,
    fetched: 0,
    accepted: 0,
    rejected: 0,
    duplicates: 0,
    written: 0,
    changed: false,
    ...patch,
  };
}

export function createAgent(deps: AgentDeps) {
  const owner = `agent-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;

  /** Three tries with growing waits. Reuses the backoff rule in jobs.ts. */
  async function extractWithBackoff(source: SourceDefinition) {
    let lastError: unknown;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        return await deps.extract(source);
      } catch (e) {
        lastError = e;
        if (attempt === 3) break;
        const wait = nextBackoffMs(attempt, 500, 4_000);
        await new Promise((r) => setTimeout(r, wait));
      }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }

  async function saveOne(next: JobState): Promise<void> {
    const all = await deps.getState();
    all[next.sourceId] = next;
    await deps.saveState(all);
  }

  async function runSource(sourceId: string, opts: RunOptions = {}): Promise<RunOutcome> {
    const startedAt = deps.now();
    const fresh = emptyState(sourceId);
    let state: JobState = fresh;

    let reg;
    try {
      reg = await deps.loadRegistry();
    } catch (e) {
      const error = `registry load failed: ${(e as Error)?.message}`;
      await deps.log({ phase: "agent:run", status: "failed", detail: error, durationMs: 0, error });
      return outcome(sourceId, { status: "failed", startedAt, error });
    }

    const source = reg.sources.find((s) => s.id === sourceId);
    if (!source) {
      return outcome(sourceId, { status: "skipped", startedAt, error: `source "${sourceId}" not found` });
    }
    if (source.managedBy !== "agent") {
      return outcome(sourceId, {
        status: "deferred",
        startedAt,
        deferred: "source-exists",
        error: "already collected by an existing collector; the agent does not duplicate it",
      });
    }
    if (!source.enabled) {
      return outcome(sourceId, { status: "deferred", startedAt, deferred: "source-disabled" });
    }

    const all = await deps.getState();
    state = { ...emptyState(sourceId), ...(all[sourceId] ?? {}) };

    if (!opts.force) {
      const limit = rateLimitAllows(state, source.rateLimit, startedAt);
      if (!limit.allowed) {
        return outcome(sourceId, { status: "deferred", startedAt, deferred: "rate-limit", error: limit.reason });
      }
      const touchesBars = source.datasets.includes("daily-bars") || source.datasets.includes("index-daily");
      if (touchesBars && deps.marketOpen()) {
        return outcome(sourceId, {
          status: "deferred",
          startedAt,
          deferred: "market-open",
          error: "market is open; live-sync owns the bars until the close",
        });
      }
    }

    const leaseKey = `run:${sourceId}`;
    const acquired = await deps.lease
      .acquire(leaseKey, owner, 5 * 60_000)
      .catch(() => false);
    if (!acquired) {
      return outcome(sourceId, {
        status: "deferred",
        startedAt,
        deferred: "locked",
        error: "another run holds the lease",
      });
    }

    state.status = "running";
    state.lastRunAt = startedAt;
    state.attempts = (state.attempts ?? 0) + 1;
    await saveOne(state);

    try {
      const extraction = await extractWithBackoff(source);
      const batch = validateBatch(extraction.records, startedAt);
      const hash = batchHash(batch.accepted);
      const unchanged = !opts.force && batch.accepted.length > 0 && hash === state.lastHash;

      let written = 0;
      if (!unchanged && !opts.dryRun && batch.accepted.length) {
        written = await deps.write(source, batch, {
          sourceId: source.id,
          method: extraction.method,
          sourceUrl: extraction.sourceUrl,
          fetchedAt: extraction.fetchedAt,
        });
      }

      const durationMs = deps.now() - startedAt;
      // Latest trade date per dataset, used by the freshness report.
      const datasetDates: Record<string, string> = { ...(state.lastDatasetDate ?? {}) };
      for (const record of extraction.records) {
        const date = record.values.tradeDate;
        if (typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
          if (!datasetDates[record.dataset] || date > datasetDates[record.dataset]) datasetDates[record.dataset] = date;
        }
      }
      state = {
        ...state,
        status: unchanged ? "skipped" : "ok",
        lastSuccessAt: unchanged ? state.lastSuccessAt ?? startedAt : startedAt,
        nextRunAt: computeNextRun(source.schedule, startedAt),
        consecutiveFailures: 0,
        lastError: null,
        lastDurationMs: durationMs,
        lastRecordCount: extraction.records.length,
        lastWrittenCount: written,
        lastAccepted: batch.accepted.length,
        lastRejected: batch.rejected.length,
        lastDuplicates: batch.duplicates,
        lastFetched: extraction.records.length,
        lastDatasetDate: datasetDates,
        availability: { ok: true, status: 200, latencyMs: durationMs, checkedAt: startedAt },
        lastHash: hash,
        recentRuns: pruneRuns([...(state.recentRuns ?? []), startedAt], startedAt),
      };
      await saveOne(state);
      await deps.log({
        phase: `agent:${source.id}`,
        status: state.status,
        detail: `${source.method}: fetched ${extraction.records.length}, accepted ${batch.accepted.length}, rejected ${batch.rejected.length}, duplicates ${batch.duplicates}, written ${written}${opts.dryRun ? " (dry run)" : ""}`,
        durationMs,
      });

      const result = outcome(source.id, {
        status: state.status,
        startedAt,
        durationMs,
        fetched: extraction.records.length,
        accepted: batch.accepted.length,
        rejected: batch.rejected.length,
        duplicates: batch.duplicates,
        written,
        changed: !unchanged,
      });
      // Learning memory records the verified outcome. It never changes data.
      await deps.onOutcome?.(source.id, result).catch(() => null);
      return result;
    } catch (e) {
      const durationMs = deps.now() - startedAt;
      const error = (e as Error)?.message ?? "unknown error";
      const failures = (state.consecutiveFailures ?? 0) + 1;
      state = {
        ...state,
        status: "failed",
        consecutiveFailures: failures,
        lastError: error,
        lastDurationMs: durationMs,
        nextRunAt: startedAt + nextBackoffMs(failures),
        availability: { ok: false, status: 0, latencyMs: durationMs, checkedAt: startedAt },
        recentRuns: pruneRuns([...(state.recentRuns ?? []), startedAt], startedAt),
      };
      await saveOne(state);
      await deps.log({ phase: `agent:${source.id}`, status: "failed", detail: error, durationMs, error });
      // Self-healing runs after the failure is saved. It can only propose or
      // roll back an approved strategy; it never writes market data.
      await deps.onFailure?.(source.id, error).catch(() => null);
      const failed = outcome(source.id, { status: "failed", startedAt, durationMs, error });
      await deps.onOutcome?.(source.id, failed).catch(() => null);
      return failed;
    } finally {
      await deps.lease.release(leaseKey, owner).catch(() => false);
    }
  }

  async function runDue(opts: RunOptions = {}): Promise<RunOutcome[]> {
    const reg = await deps.loadRegistry();
    const states = await deps.getState();
    const now = deps.now();
    const due = runnableSources(reg).filter((s: SourceDefinition) => {
      const state = states[s.id] ?? emptyState(s.id);
      return isDue(state, s.schedule, now);
    });
    const results: RunOutcome[] = [];
    for (const source of due) results.push(await runSource(source.id, opts));
    return results;
  }

  async function health(): Promise<AgentHealth> {
    const now = deps.now();
    let reg = null;
    let error: string | null = null;
    try {
      reg = await deps.loadRegistry();
    } catch (e) {
      error = (e as Error)?.message ?? "registry load failed";
    }
    const states = await deps.getState();
    return buildHealth(reg, states, now, error);
  }

  return { runSource, runDue, health };
}

type Agent = ReturnType<typeof createAgent>;

let agentPromise: Promise<Agent> | null = null;

/** The app-wide agent, wired to the real registry, state file and database. */
export async function getAgent(): Promise<Agent> {
  if (!agentPromise) {
    agentPromise = (async () => {
      const [{ loadRuntimeDeps }, { readState, writeState }, { dbLeaseStore, memoryLeaseStore }, lockCore] = await Promise.all([
        import("./pipeline"),
        import("./state"),
        import("./lock"),
        import("./lock-core"),
      ]);
      // One in-process lease map, used only when the database is unreachable.
      const fallbackLease = memoryLeaseStore();
      const dbLease: AgentDeps["lease"] = {
        acquire: async (key, who, ttl) => {
          const primary = await lockCore.tryAcquire(dbLeaseStore, key, who, ttl).catch(() => null);
          if (primary?.acquired) return true;
          if (primary) return false;
          const fallback = await lockCore.tryAcquire(fallbackLease, key, who, ttl);
          return fallback.acquired;
        },
                release: async (key, who) => {
          // Release from both stores: a lease taken through the in-process
          // fallback (database unreachable at acquire time) must not stay
          // held just because the database store never saw it.
          await lockCore.tryReleaseEverywhere([dbLeaseStore, fallbackLease], key, who).catch(() => false);
        },
      };
      const runtime = await loadRuntimeDeps();
      return createAgent({
        ...runtime,
        getState: readState,
        saveState: writeState,
        lease: dbLease,
        onFailure: async (sourceId, error) => {
          const { onExtractionFailure } = await import("./healing/heal");
          return onExtractionFailure(sourceId, error);
        },
        onOutcome: async (sourceId, result) => {
          const { recordRunOutcome } = await import("./learning/engine");
          return recordRunOutcome(sourceId, result);
        },
      });
    })();
  }
  return agentPromise;
}
