/**
 * Field-level verification (step 7, phase 5).
 *
 * Input: the same record seen by several sources. Output: one decision per
 * field, with the source and the reason. A conflict is flagged, never guessed.
 * Nothing here writes to a database.
 */

import { DATASETS, type DatasetId } from "./datasets";

export type VerifiedField = "open" | "high" | "low" | "close" | "volume" | "trades";

export type CandidateRecord = {
  sourceId: string;
  dataset: DatasetId;
  symbol: string;
  tradeDate: string;
  /** Epoch ms when the source answered. */
  fetchedAt: number;
  values: Partial<Record<VerifiedField, number | null>>;
};

export type FieldDecision = {
  field: VerifiedField;
  value: number | null;
  sourceId: string | null;
  reason: string;
  confidence: number;
};

export type VerifiedRecord = {
  dataset: DatasetId;
  symbol: string;
  tradeDate: string;
  status: "verified" | "conflict" | "incomplete" | "invalid";
  values: Partial<Record<VerifiedField, number>>;
  decisions: FieldDecision[];
  sources: string[];
  conflicts: string[];
  notes: string[];
};

export type VerifyOptions = {
  /** A candidate older than this is stale and cannot win. */
  maxAgeMs?: number;
  now: number;
  /** Relative price tolerance between two sources of the same authority tier. */
  priceTolerancePct?: number;
  volumeTolerancePct?: number;
};

function isNum(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

/** Hard OHLCV rules. Returns the list of problems. */
export function ohlcvProblems(values: Partial<Record<VerifiedField, number | null>>): string[] {
  const problems: string[] = [];
  const { open, high, low, close, volume } = values;
  for (const [name, v] of Object.entries({ open, high, low, close })) {
    if (!isNum(v) || v <= 0) problems.push(`${name} is not a positive number`);
  }
  if (volume != null && (!isNum(volume) || volume < 0)) problems.push("volume is negative or not a number");
  if (isNum(open) && isNum(high) && isNum(low) && isNum(close)) {
    if (high < Math.max(open, close, low)) problems.push("high is below open, close or low");
    if (low > Math.min(open, close, high)) problems.push("low is above open, close or high");
  }
  return problems;
}

function authorityRank(dataset: DatasetId, sourceId: string): number {
  const list = DATASETS[dataset].authority;
  const i = list.indexOf(sourceId);
  return i === -1 ? list.length + 1 : i;
}

function agree(a: number, b: number, tolerancePct: number): boolean {
  const base = Math.max(Math.abs(a), Math.abs(b), 1e-9);
  return Math.abs(a - b) / base <= tolerancePct / 100;
}

/**
 * Verify one logical record (symbol + tradeDate) from its candidates.
 * A field is accepted only when the top valid source has no disagreement from
 * another valid source at the same authority tier.
 */
export function verifyRecord(
  dataset: DatasetId,
  symbol: string,
  tradeDate: string,
  candidates: CandidateRecord[],
  opts: VerifyOptions,
): VerifiedRecord {
  const maxAge = opts.maxAgeMs ?? 30 * 60_000;
  const priceTol = opts.priceTolerancePct ?? 0.5;
  const volTol = opts.volumeTolerancePct ?? 1;
  const fields = DATASETS[dataset].requiredFields as VerifiedField[];
  const decisions: FieldDecision[] = [];
  const conflicts: string[] = [];
  const notes: string[] = [];

  const valid: CandidateRecord[] = [];
  for (const c of candidates) {
    if (c.symbol !== symbol || c.tradeDate !== tradeDate) continue;
    if (opts.now - c.fetchedAt > maxAge) {
      notes.push(`${c.sourceId} is stale (${Math.round((opts.now - c.fetchedAt) / 1000)}s old)`);
      continue;
    }
    const problems = ohlcvProblems(c.values);
    if (problems.length) {
      notes.push(`${c.sourceId} rejected: ${problems.join("; ")}`);
      continue;
    }
    valid.push(c);
  }
  valid.sort((a, b) => authorityRank(dataset, a.sourceId) - authorityRank(dataset, b.sourceId) || b.fetchedAt - a.fetchedAt);

  const values: Partial<Record<VerifiedField, number>> = {};
  for (const field of fields) {
    const seen = valid.filter((c) => isNum(c.values[field]));
    if (!seen.length) {
      decisions.push({ field, value: null, sourceId: null, reason: "no valid source gave this field", confidence: 0 });
      continue;
    }
    const top = seen[0];
    const tolerance = field === "volume" ? volTol : priceTol;
    const value = Number(top.values[field]);
    const disagreeing = seen.filter((c) => c !== top && !agree(Number(c.values[field]), value, tolerance));
    // The official source may stand alone. Any other top source that is
    // contradicted by another valid source is a conflict, not a guess.
    const topIsOfficial = top.sourceId === DATASETS[dataset].authority[0];
    if (disagreeing.length && !topIsOfficial) {
      conflicts.push(`${field}: ${top.sourceId}=${value} vs ${disagreeing.map((c) => `${c.sourceId}=${c.values[field]}`).join(", ")}`);
      decisions.push({ field, value: null, sourceId: null, reason: "sources disagree; not accepted", confidence: 0 });
      continue;
    }
    if (disagreeing.length) {
      notes.push(`${field}: kept ${top.sourceId}=${value}; ${disagreeing.map((c) => `${c.sourceId}=${c.values[field]}`).join(", ")} disagrees`);
    }
    values[field] = value;
    const corroborated = seen.filter((c) => c !== top && agree(Number(c.values[field]), value, tolerance)).map((c) => c.sourceId);
    decisions.push({
      field,
      value,
      sourceId: top.sourceId,
      reason: corroborated.length
        ? `${top.sourceId} is the top authority and ${corroborated.join(", ")} agrees`
        : `${top.sourceId} is the only valid source for this field`,
      confidence: corroborated.length ? 0.9 : 0.6,
    });
  }

  let status: VerifiedRecord["status"];
  if (conflicts.length) status = "conflict";
  else if (fields.some((f) => values[f] === undefined)) status = "incomplete";
  else status = "verified";

  return {
    dataset,
    symbol,
    tradeDate,
    status,
    values,
    decisions,
    sources: candidates.map((c) => c.sourceId),
    conflicts,
    notes,
  };
}

export function verifyBatch(
  dataset: DatasetId,
  candidates: CandidateRecord[],
  opts: VerifyOptions,
): VerifiedRecord[] {
  const keys = new Set(candidates.map((c) => `${c.symbol}|${c.tradeDate}`));
  const out: VerifiedRecord[] = [];
  for (const key of keys) {
    const [symbol, tradeDate] = key.split("|");
    out.push(verifyRecord(dataset, symbol, tradeDate, candidates, opts));
  }
  return out.sort((a, b) => (a.symbol + a.tradeDate).localeCompare(b.symbol + b.tradeDate));
}

/** Only verified rows may reach a canonical writer. */
export function canonicalOnly(records: VerifiedRecord[]): VerifiedRecord[] {
  return records.filter((r) => r.status === "verified");
}
