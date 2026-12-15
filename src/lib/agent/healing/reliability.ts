/**
 * Source reliability score (step 5).
 *
 * A simple, explainable score from facts we already store: consecutive
 * failures, last success age, availability and the schedule. No hidden model.
 */

import { expectedEveryMs } from "../freshness";
import type { JobState, SourceDefinition } from "../types";

export type Reliability = {
  sourceId: string;
  score: number;
  level: "good" | "watch" | "poor";
  consecutiveFailures: number;
  lastSuccessAt: number | null;
  ageMs: number | null;
  availabilityOk: boolean | null;
  notes: string[];
};

export function reliabilityFor(source: SourceDefinition, state: JobState | undefined, now: number): Reliability {
  const notes: string[] = [];
  let score = 100;

  const failures = state?.consecutiveFailures ?? 0;
  if (failures > 0) {
    const penalty = Math.min(failures * 15, 60);
    score -= penalty;
    notes.push(`${failures} failure(s) in a row (-${penalty})`);
  }

  const lastSuccessAt = state?.lastSuccessAt ?? null;
  const ageMs = lastSuccessAt == null ? null : Math.max(0, now - lastSuccessAt);
  const limit = Math.max(expectedEveryMs(source.schedule) * 2, 15 * 60_000);
  if (ageMs == null) {
    score -= 20;
    notes.push("no successful run yet (-20)");
  } else if (ageMs > limit) {
    score -= 25;
    notes.push(`last success is ${Math.round(ageMs / 60_000)} min old (-25)`);
  }

  const availabilityOk = state?.availability ? state.availability.ok : null;
  if (availabilityOk === false) {
    score -= 20;
    notes.push("last availability check failed (-20)");
  }

  score = Math.max(0, Math.min(100, score));
  const level = score >= 80 ? "good" : score >= 50 ? "watch" : "poor";
  return { sourceId: source.id, score, level, consecutiveFailures: failures, lastSuccessAt, ageMs, availabilityOk, notes };
}
