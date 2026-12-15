/**
 * Learning analysis (step 6). Pure functions over stored observations.
 *
 * Every pattern and recommendation carries its evidence and a confidence
 * score. Confidence grows with the number of observations and with how
 * consistent they are; it is capped so a small sample never looks certain.
 */

import { createHash } from "node:crypto";

import type { LearningMemory, Observation, Pattern, Recommendation } from "./memory";

export type StrategyStat = {
  strategyId: string | null;
  version: number | null;
  runs: number;
  successes: number;
  failures: number;
  successRate: number;
  avgDurationMs: number;
  lastUsedAt: string;
};

export type LearningStats = {
  total: number;
  successes: number;
  failures: number;
  verified: number;
  successRate: number;
  lastSuccessAt: string | null;
  perStrategy: StrategyStat[];
};

export function statsFor(observations: Observation[]): LearningStats {
  const successes = observations.filter((o) => o.outcome === "success").length;
  const failures = observations.length - successes;
  const byStrategy = new Map<string, Observation[]>();
  for (const o of observations) {
    const key = o.strategyId ?? "registry";
    byStrategy.set(key, [...(byStrategy.get(key) ?? []), o]);
  }
  const perStrategy: StrategyStat[] = [...byStrategy.entries()].map(([key, rows]) => {
    const ok = rows.filter((r) => r.outcome === "success").length;
    return {
      strategyId: key === "registry" ? null : key,
      version: rows[rows.length - 1]?.strategyVersion ?? null,
      runs: rows.length,
      successes: ok,
      failures: rows.length - ok,
      successRate: rows.length ? ok / rows.length : 0,
      avgDurationMs: Math.round(rows.reduce((sum, r) => sum + r.durationMs, 0) / rows.length),
      lastUsedAt: rows[rows.length - 1]?.at ?? "",
    };
  });
  const lastSuccess = [...observations].reverse().find((o) => o.outcome === "success");
  return {
    total: observations.length,
    successes,
    failures,
    verified: observations.filter((o) => o.verified).length,
    successRate: observations.length ? successes / observations.length : 0,
    lastSuccessAt: lastSuccess?.at ?? null,
    perStrategy,
  };
}

/** Confidence from sample size and consistency, 0..0.95. */
export function confidenceFor(samples: number, consistency: number): number {
  if (samples <= 0) return 0;
  const sampleFactor = Math.min(1, samples / 10);
  const value = 0.25 + 0.55 * sampleFactor + 0.15 * Math.max(0, Math.min(1, consistency));
  return Math.round(Math.min(0.95, value) * 100) / 100;
}

function patternId(sourceId: string, kind: string, key: string): string {
  return `${sourceId}:${kind}:${key}`.toLowerCase().replace(/[^a-z0-9:-]+/g, "-").slice(0, 80);
}

export function detectPatterns(memory: LearningMemory, now: number): Pattern[] {
  const rows = memory.observations;
  const patterns: Pattern[] = [];
  const recent = rows.slice(-20);

  // Repeated failures with the same cause.
  const failureGroups = new Map<string, Observation[]>();
  for (const o of recent.filter((r) => r.outcome === "failure")) {
    const key = o.errorKind ?? "unknown";
    failureGroups.set(key, [...(failureGroups.get(key) ?? []), o]);
  }
  for (const [kind, group] of failureGroups) {
    if (group.length < 3) continue;
    patterns.push({
      id: patternId(memory.sourceId, "repeated-failure", kind),
      kind: "repeated-failure",
      sourceId: memory.sourceId,
      summary: `${group.length} failures with the same cause (${kind}) in the last ${recent.length} runs`,
      occurrences: group.length,
      confidence: confidenceFor(group.length, group.length / Math.max(1, recent.length)),
      evidence: group.slice(-3).map((o) => `${o.at}: ${o.error ?? kind}`),
      firstSeenAt: group[0].at,
      lastSeenAt: group[group.length - 1].at,
    });
  }

  // Data quality anomaly: many rows rejected or duplicated.
  const quality = recent.filter((o) => o.outcome === "success" && (o.accepted > 0 || o.rejected > 0));
  const badRows = quality.reduce((sum, o) => sum + o.rejected, 0);
  const goodRows = quality.reduce((sum, o) => sum + o.accepted, 0);
  if (quality.length >= 3 && goodRows > 0 && badRows / (badRows + goodRows) > 0.2) {
    patterns.push({
      id: patternId(memory.sourceId, "quality-anomaly", "rejected-rows"),
      kind: "quality-anomaly",
      sourceId: memory.sourceId,
      summary: `${badRows} of ${badRows + goodRows} rows failed validation in the last ${quality.length} runs`,
      occurrences: badRows,
      confidence: confidenceFor(quality.length, badRows / (badRows + goodRows)),
      evidence: quality.slice(-3).map((o) => `${o.at}: ${o.accepted} accepted, ${o.rejected} rejected`),
      firstSeenAt: quality[0].at,
      lastSeenAt: quality[quality.length - 1].at,
    });
  }

  // Strategy regression: the active version does worse than an older one.
  const stats = statsFor(rows);
  // The active strategy is the one used most recently, not the first stored.
  const candidates = stats.perStrategy
    .filter((s) => s.strategyId !== null && s.runs >= 3)
    .sort((a, b) => (a.lastUsedAt < b.lastUsedAt ? 1 : -1));
  const active = candidates[0];
  const older = candidates
    .filter((s) => s.strategyId !== active?.strategyId)
    .sort((a, b) => b.successRate - a.successRate)[0];
  if (active && older && older.successRate - active.successRate >= 0.2) {
    patterns.push({
      id: patternId(memory.sourceId, "strategy-regression", active.strategyId ?? "registry"),
      kind: "strategy-regression",
      sourceId: memory.sourceId,
      summary: `strategy ${active.strategyId} succeeds ${Math.round(active.successRate * 100)}% vs ${Math.round(older.successRate * 100)}% for ${older.strategyId}`,
      occurrences: active.runs,
      confidence: confidenceFor(active.runs + older.runs, older.successRate - active.successRate),
      evidence: [
        `${active.strategyId}: ${active.successes}/${active.runs} ok`,
        `${older.strategyId}: ${older.successes}/${older.runs} ok`,
      ],
      firstSeenAt: active.lastUsedAt,
      lastSeenAt: active.lastUsedAt,
    });
  }

  // Freshness lag: verified data is older than two days.
  const lastVerified = [...rows].reverse().find((o) => o.verified && o.datasetDate);
  if (lastVerified?.datasetDate) {
    const ageDays = (now - Date.parse(`${lastVerified.datasetDate}T00:00:00Z`)) / 86_400_000;
    if (ageDays > 2) {
      patterns.push({
        id: patternId(memory.sourceId, "freshness-lag", "dataset-date"),
        kind: "freshness-lag",
        sourceId: memory.sourceId,
        summary: `newest verified data is ${Math.floor(ageDays)} days old (${lastVerified.datasetDate})`,
        occurrences: 1,
        confidence: confidenceFor(rows.length, Math.min(1, ageDays / 7)),
        evidence: [`last verified dataset date ${lastVerified.datasetDate} at ${lastVerified.at}`],
        firstSeenAt: lastVerified.at,
        lastSeenAt: lastVerified.at,
      });
    }
  }

  return patterns;
}

/**
 * Build recommendations from patterns. Existing recommendations keep their
 * status; a new one is added only when no open recommendation of the same
 * kind and payload exists.
 */
export function buildRecommendations(memory: LearningMemory, patterns: Pattern[], now: number): Recommendation[] {
  const at = new Date(now).toISOString();
  const existing = [...memory.recommendations];
  const open = (kind: string, key: string) =>
    existing.some((r) => r.kind === kind && (r.status === "proposed" || r.status === "approved") && JSON.stringify(r.payload) === key);

  const add = (kind: Recommendation["kind"], payload: Recommendation["payload"], confidence: number, evidence: string[], note: string) => {
    const key = JSON.stringify(payload);
    if (open(kind, key)) return;
    // Deterministic id from source + kind + payload (audit fix E): the same
    // analysis always produces the same id, so an open recommendation can
    // never be duplicated by a random suffix.
    const digest = createHash("sha256").update(`${memory.sourceId}|${kind}|${key}`).digest("hex").slice(0, 10);
    existing.push({
      id: `${memory.sourceId}:${kind}:${digest}`,
      sourceId: memory.sourceId,
      kind,
      status: "proposed",
      confidence,
      evidence,
      payload,
      createdAt: at,
      updatedAt: at,
      ...(note ? { note } : {}),
    } as Recommendation);
  };

  const stats = statsFor(memory.observations);
  const lastInterval = [...memory.observations].reverse().find((o) => o.intervalMinutes != null)?.intervalMinutes ?? null;

  const repeated = patterns.find((p) => p.kind === "repeated-failure");
  if (repeated && lastInterval != null && lastInterval < 240) {
    const next = Math.min(240, Math.max(lastInterval * 2, 15));
    add(
      "schedule",
      { intervalMinutes: next },
      repeated.confidence,
      [`${repeated.summary}`, `current interval ${lastInterval} min`, `suggested interval ${next} min`],
      "slower schedule after repeated failures",
    );
  }

  const lag = patterns.find((p) => p.kind === "freshness-lag");
  if (lag && lastInterval != null && lastInterval > 5) {
    const next = Math.max(5, Math.round(lastInterval / 2));
    add(
      "schedule",
      { intervalMinutes: next },
      lag.confidence,
      [lag.summary, `current interval ${lastInterval} min`, `suggested interval ${next} min`],
      "faster schedule to reduce freshness lag",
    );
  }

  const regression = patterns.find((p) => p.kind === "strategy-regression");
  if (regression) {
    const best = stats.perStrategy
      .filter((s) => s.strategyId && s.runs >= 3)
      .sort((a, b) => b.successRate - a.successRate)[0];
    if (best?.strategyId) {
      add(
        "strategy",
        { strategyId: best.strategyId },
        regression.confidence,
        [regression.summary, `${best.strategyId}: ${best.successes}/${best.runs} ok`],
        "older strategy performs better",
      );
    }
  }

  return existing;
}

export function analyze(memory: LearningMemory, now: number): LearningMemory {
  const patterns = detectPatterns(memory, now);
  const recommendations = buildRecommendations(memory, patterns, now);
  return { ...memory, patterns, recommendations };
}
