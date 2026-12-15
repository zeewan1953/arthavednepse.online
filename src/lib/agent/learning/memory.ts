/**
 * Learning memory (step 6).
 *
 * One JSON file per source under data/agent/learning/. It holds:
 *  - observations: one row per finished run, with source, time, strategy
 *    version and validation result;
 *  - patterns: repeated failure and quality anomalies found in the history;
 *  - recommendations: explainable suggestions for the administrator.
 *
 * Only a run that passed validation is marked `verified`. A failed run is
 * stored as a failure and is never used as a success example.
 */

import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

export const MAX_OBSERVATIONS = 200;
export const RETENTION_DAYS = 90;

export type Observation = {
  id: string;
  at: string;
  sourceId: string;
  strategyId: string | null;
  strategyVersion: number | null;
  outcome: "success" | "failure";
  /** True only when the run passed validation with no rejected row. */
  verified: boolean;
  accepted: number;
  rejected: number;
  duplicates: number;
  written: number;
  errorKind: string | null;
  error: string | null;
  datasetDate: string | null;
  durationMs: number;
  intervalMinutes: number | null;
  evidence: string;
};

export type PatternKind = "repeated-failure" | "quality-anomaly" | "strategy-regression" | "freshness-lag";

export type Pattern = {
  id: string;
  kind: PatternKind;
  sourceId: string;
  summary: string;
  occurrences: number;
  confidence: number;
  evidence: string[];
  firstSeenAt: string;
  lastSeenAt: string;
};

export type RecommendationKind = "schedule" | "strategy" | "manual";
export type RecommendationStatus = "proposed" | "approved" | "rejected" | "disabled";

export type Recommendation = {
  id: string;
  sourceId: string;
  kind: RecommendationKind;
  status: RecommendationStatus;
  confidence: number;
  evidence: string[];
  payload: { intervalMinutes?: number; strategyId?: string; note?: string };
  createdAt: string;
  updatedAt: string;
  appliedAt?: string;
};

export type ScheduleOverride = { intervalMinutes: number; recommendationId: string; appliedAt: string };

export type LearningMemory = {
  sourceId: string;
  version: 1;
  updatedAt: string;
  observations: Observation[];
  patterns: Pattern[];
  recommendations: Recommendation[];
};

export type Overrides = Record<string, ScheduleOverride>;

export function learningDir(custom?: string): string {
  if (custom) return custom;
  const base = process.env.VERCEL === "1" ? "/tmp/agent" : path.join(process.cwd(), "data", "agent");
  return path.join(base, "learning");
}

function memoryFile(sourceId: string, dir = learningDir()): string {
  return path.join(dir, `${sourceId}.json`);
}

export function observationId(input: {
  sourceId: string;
  at: string;
  strategyId: string | null;
  outcome: string;
  accepted: number;
  rejected: number;
}): string {
  return createHash("sha256")
    .update(`${input.sourceId}|${input.at}|${input.strategyId ?? "-"}|${input.outcome}|${input.accepted}|${input.rejected}`)
    .digest("hex")
    .slice(0, 24);
}

export function emptyMemory(sourceId: string): LearningMemory {
  return { sourceId, version: 1, updatedAt: "", observations: [], patterns: [], recommendations: [] };
}

export async function readMemory(sourceId: string, dir = learningDir()): Promise<LearningMemory> {
  try {
    const parsed = JSON.parse(await fs.readFile(memoryFile(sourceId, dir), "utf-8")) as LearningMemory;
    return {
      sourceId,
      version: 1,
      updatedAt: String(parsed.updatedAt ?? ""),
      observations: Array.isArray(parsed.observations) ? parsed.observations : [],
      patterns: Array.isArray(parsed.patterns) ? parsed.patterns : [],
      recommendations: Array.isArray(parsed.recommendations) ? parsed.recommendations : [],
    };
  } catch {
    return emptyMemory(sourceId);
  }
}

export async function writeMemory(memory: LearningMemory, dir = learningDir()): Promise<void> {
  const file = memoryFile(memory.sourceId, dir);
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify({ ...memory, updatedAt: new Date().toISOString() }, null, 2), "utf-8");
  await fs.rename(tmp, file);
}

/** Drop old rows and keep the newest N. Bounded storage. */
export function pruneObservations(observations: Observation[], now: number, max = MAX_OBSERVATIONS): Observation[] {
  const cutoff = now - RETENTION_DAYS * 24 * 60 * 60_000;
  const kept = observations.filter((o) => {
    const t = Date.parse(o.at);
    return Number.isFinite(t) && t >= cutoff;
  });
  return kept.slice(-max);
}

/** Add one observation. A duplicate id is ignored, not counted twice. */
export function addObservation(
  memory: LearningMemory,
  observation: Observation,
  now: number,
): { memory: LearningMemory; added: boolean } {
  if (memory.observations.some((o) => o.id === observation.id)) {
    return { memory, added: false };
  }
  const observations = pruneObservations([...memory.observations, observation], now);
  return { memory: { ...memory, observations }, added: true };
}

export async function readOverrides(dir = learningDir()): Promise<Overrides> {
  try {
    return JSON.parse(await fs.readFile(path.join(dir, "overrides.json"), "utf-8")) as Overrides;
  } catch {
    return {};
  }
}

export async function writeOverrides(overrides: Overrides, dir = learningDir()): Promise<void> {
  const file = path.join(dir, "overrides.json");
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(overrides, null, 2), "utf-8");
  await fs.rename(tmp, file);
}
