/**
 * Learning engine I/O (step 6).
 *
 * Records one observation per finished run, re-runs the analysis, and stores
 * the result. Administrator decisions on recommendations are audited and can
 * be rolled back. A schedule recommendation takes effect only after approval,
 * through an override file — the registry is never edited.
 */

import { appendAudit } from "../healing/audit";
import { activeStrategy } from "../healing/strategies";
import { loadRegistry } from "../registry";
import { readState } from "../state";
import type { JobState, RegistryFile, RunOutcome, SourceDefinition } from "../types";
import { analyze, statsFor, type LearningStats } from "./learn";
import {
  addObservation,
  learningDir,
  observationId,
  readMemory,
  readOverrides,
  writeMemory,
  writeOverrides,
  type LearningMemory,
  type Observation,
  type Recommendation,
  type RecommendationStatus,
} from "./memory";

export type LearningView = {
  memory: LearningMemory;
  stats: LearningStats;
  overrides: Record<string, { intervalMinutes: number; recommendationId: string; appliedAt: string }>;
};

function errorKindOf(outcome: RunOutcome): string | null {
  if (outcome.status !== "failed") return null;
  const text = String(outcome.error ?? "").toLowerCase();
  if (/403|access denied|captcha|robots|login/.test(text)) return "access-restricted";
  if (/timed out|timeout|econn|enotfound|socket/.test(text)) return "timeout";
  if (/table \d+ is missing|no table/.test(text)) return "selector-broken";
  if (/mapping|required fields/.test(text)) return "layout-change";
  if (/recordpath|not an array/.test(text)) return "schema-change";
  if (/empty|no records/.test(text)) return "data-missing";
  return "unknown";
}

export function buildObservation(input: {
  source: SourceDefinition;
  outcome: RunOutcome;
  strategy: { id: string; version: number } | null;
  datasetDate: string | null;
  now: number;
}): Observation {
  const { source, outcome, strategy, datasetDate, now } = input;
  const at = new Date(outcome.startedAt || now).toISOString();
  const verified = outcome.status === "ok" && outcome.accepted > 0 && outcome.rejected === 0;
  const success = outcome.status === "ok" || outcome.status === "skipped";
  return {
    id: observationId({
      sourceId: source.id,
      at,
      strategyId: strategy?.id ?? null,
      outcome: success ? "success" : "failure",
      accepted: outcome.accepted,
      rejected: outcome.rejected,
    }),
    at,
    sourceId: source.id,
    strategyId: strategy?.id ?? null,
    strategyVersion: strategy?.version ?? null,
    outcome: success ? "success" : "failure",
    verified,
    accepted: outcome.accepted,
    rejected: outcome.rejected,
    duplicates: outcome.duplicates,
    written: outcome.written,
    errorKind: errorKindOf(outcome),
    error: outcome.error ?? null,
    datasetDate,
    durationMs: outcome.durationMs,
    intervalMinutes: source.schedule.kind === "interval" ? source.schedule.minutes : null,
    evidence: verified
      ? `${outcome.accepted} rows passed validation with no rejected row`
      : success
        ? `run finished without a verified batch (${outcome.accepted} accepted, ${outcome.rejected} rejected)`
        : `run failed: ${outcome.error ?? "unknown error"}`,
  };
}

/** Record one run. Duplicate observations are ignored. */
export async function recordRunOutcome(
  sourceId: string,
  outcome: RunOutcome,
  dir = learningDir(),
  auditDir?: string,
): Promise<{ added: boolean; memory: LearningMemory }> {
  const reg = await loadRegistry().catch(() => null);
  const source = reg?.sources.find((s) => s.id === sourceId);
  if (!source) return { added: false, memory: await readMemory(sourceId, dir) };

  const [strategy, states] = await Promise.all([
    activeStrategy(sourceId).catch(() => null),
    readState().catch((): Record<string, JobState> => ({})),
  ]);
  const datasetDate = Object.values(states[sourceId]?.lastDatasetDate ?? {}).sort().pop() ?? null;
  const observation = buildObservation({ source, outcome, strategy, datasetDate, now: Date.now() });

  const before = await readMemory(sourceId, dir);
  const { memory, added } = addObservation(before, observation, Date.now());
  if (!added) return { added: false, memory: before };

  const analyzed = analyze(memory, Date.now());
  await writeMemory(analyzed, dir);
  await appendAudit({
    at: new Date().toISOString(),
    actor: "agent",
    action: "learning",
    sourceId,
    detail: `${observation.outcome}${observation.verified ? " (verified)" : ""}: ${observation.evidence}`,
    meta: { observationId: observation.id, strategyId: observation.strategyId, patterns: analyzed.patterns.length },
  }, auditDir);
  return { added: true, memory: analyzed };
}

export async function readLearning(sourceId: string, dir = learningDir()): Promise<LearningView> {
  const memory = await readMemory(sourceId, dir);
  const overrides = await readOverrides(dir);
  return { memory, stats: statsFor(memory.observations), overrides };
}

export type DecisionAction = "approve" | "reject" | "disable" | "rollback";

/** Administrator decision on one recommendation. Audited and reversible. */
export async function decideRecommendation(
  sourceId: string,
  recommendationId: string,
  action: DecisionAction,
  dir = learningDir(),
  auditDir?: string,
): Promise<{ recommendation: Recommendation; overrideRemoved: boolean }> {
  const memory = await readMemory(sourceId, dir);
  const rec = memory.recommendations.find((r) => r.id === recommendationId);
  if (!rec) throw new Error(`recommendation "${recommendationId}" not found`);

  const status: RecommendationStatus =
    action === "approve" ? "approved" : action === "reject" ? "rejected" : "disabled";
  rec.status = status;
  rec.updatedAt = new Date().toISOString();

  const overrides = await readOverrides(dir);
  let overrideRemoved = false;
  if (action === "approve" && rec.kind === "schedule" && rec.payload.intervalMinutes) {
    rec.appliedAt = rec.updatedAt;
    overrides[sourceId] = {
      intervalMinutes: rec.payload.intervalMinutes,
      recommendationId: rec.id,
      appliedAt: rec.updatedAt,
    };
    await writeOverrides(overrides, dir);
  }
  if ((action === "rollback" || action === "disable" || action === "reject") && overrides[sourceId]?.recommendationId === rec.id) {
    delete overrides[sourceId];
    await writeOverrides(overrides, dir);
    overrideRemoved = true;
    rec.appliedAt = undefined;
  }

  await writeMemory(memory, dir);
  await appendAudit({
    at: new Date().toISOString(),
    actor: "admin",
    action: action === "approve" ? "approval" : action === "reject" ? "rejection" : action === "disable" ? "disable" : "rollback",
    sourceId,
    detail: `${action} learning recommendation ${rec.id} (${rec.kind})`,
    meta: { recommendationId: rec.id, payload: rec.payload, overrideRemoved },
  }, auditDir);
  return { recommendation: rec, overrideRemoved };
}

/** Merge approved schedule overrides into the registry view used by the tick. */
export async function applyScheduleOverrides(reg: RegistryFile, dir = learningDir()): Promise<RegistryFile> {
  const overrides = await readOverrides(dir);
  if (!Object.keys(overrides).length) return reg;
  return {
    ...reg,
    sources: reg.sources.map((source) => {
      const override = overrides[source.id];
      if (!override || source.schedule.kind !== "interval") return source;
      return { ...source, schedule: { ...source.schedule, minutes: override.intervalMinutes } };
    }),
  };
}
