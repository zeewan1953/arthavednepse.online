// Pure data-layer helpers: delta detection, stable checksums, idempotency keys.
// No DB, no network, no broker. Safe to unit test and reuse in workers.

export type SnapshotRow = Record<string, unknown>;

export type DiffResult<T extends SnapshotRow> = {
  inserted: T[];
  updated: T[];
  unchanged: T[];
  removedKeys: string[];
};

/** Deterministic FNV-1a 32-bit hash of a canonical JSON string. */
export function stableChecksum(value: unknown): string {
  const text = canonicalJson(value);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

/** JSON with sorted object keys so equal data always gives equal text. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortValue(value));
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortValue);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(value as Record<string, unknown>).sort()) {
      out[k] = sortValue((value as Record<string, unknown>)[k]);
    }
    return out;
  }
  return value;
}

/** Stable key from parts. Never includes a timestamp unless the caller wants one. */
export function idempotencyKey(parts: Array<string | number | null | undefined>): string {
  return parts.map((p) => String(p ?? "").trim()).join("|");
}

/** Source + symbol + as-of timestamp + checksum. Retries produce the same key. */
export function recordKey(source: string, entity: string, asOf: string, payload: unknown): string {
  return idempotencyKey([source, entity, asOf, stableChecksum(payload)]);
}

/**
 * Compare a previous snapshot with a new one by a stable key.
 * Returns only changed rows plus removed keys. No row is invented.
 */
export function diffSnapshot<T extends SnapshotRow>(
  prev: T[],
  next: T[],
  keyOf: (row: T) => string,
): DiffResult<T> {
  const prevMap = new Map<string, T>();
  for (const row of prev) prevMap.set(keyOf(row), row);
  const nextMap = new Map<string, T>();
  for (const row of next) nextMap.set(keyOf(row), row);

  const inserted: T[] = [];
  const updated: T[] = [];
  const unchanged: T[] = [];

  for (const [k, row] of nextMap) {
    const old = prevMap.get(k);
    if (!old) { inserted.push(row); continue; }
    if (stableChecksum(old) === stableChecksum(row)) unchanged.push(row);
    else updated.push(row);
  }

  const removedKeys: string[] = [];
  for (const k of prevMap.keys()) if (!nextMap.has(k)) removedKeys.push(k);

  return { inserted, updated, unchanged, removedKeys };
}

export type FeedStatus = "OK" | "STALE" | "MISSING" | "API_DROP" | "NO_DATA";

export type FeedObservation = {
  lastSuccessTs: number | null;
  nowTs: number;
  maxAgeMs: number;
  lastError?: string | null;
  rowCount?: number;
};

/** Classify a feed without inventing data. */
export function classifyFeed(f: FeedObservation): FeedStatus {
  if (f.lastError && /timeout|econn|socket|dns|fetch failed/i.test(f.lastError)) return "API_DROP";
  if (f.lastSuccessTs == null) return f.lastError ? "MISSING" : "NO_DATA";
  if (f.rowCount === 0) return "NO_DATA";
  if (f.nowTs - f.lastSuccessTs > f.maxAgeMs) return "STALE";
  return "OK";
}

/** Retry gate: stop new retry plans when the sample is already broken. */
export type RetryDecision = { allow: boolean; reason: string };

export function retryGate(status: FeedStatus, consecutiveFailures: number, maxFailures = 5): RetryDecision {
  if (status === "OK") return { allow: false, reason: "feed healthy; no retry needed" };
  if (status === "NO_DATA") return { allow: false, reason: "market closed or empty source; do not retry" };
  if (consecutiveFailures >= maxFailures) return { allow: false, reason: `sample gate: ${consecutiveFailures} failures` };
  return { allow: true, reason: "retry allowed with backoff" };
}

/** Cache key for an authoritative read. */
export function cacheKey(entity: string, id: string, asOf?: string): string {
  return asOf ? `${entity}:${id}:${asOf}` : `${entity}:${id}`;
}
