"use client";

// Client-side cache: memory (fast) + localStorage (survives reload).
//
// Two APIs:
//  - readCache / writeCache: legacy simple key→value API used by the
//    broker-analysis / accumulation sections. Kept source-compatible; values
//    are now stored inside a versioned envelope so age/validity can be checked.
//  - readSnapshot / writeSnapshot: structured API for new callers. Each entry
//    records when it was saved and when it expires, is validated before use,
//    and is bounded in size. Corrupt or incompatible entries are discarded
//    instead of being handed to the UI.

export const CACHE_SCHEMA_VERSION = 1;

const PREFIX = "axion:cache:";
const INDEX_KEY = `${PREFIX}__index__`;
/** Reject individual entries bigger than this many JSON characters. */
const DEFAULT_MAX_ENTRY_CHARS = 400_000;
/** Rough budget for all axion cache entries in localStorage (~3.5 MB). */
const DEFAULT_MAX_TOTAL_CHARS = 3_500_000;
const MAX_MEM_ENTRIES = 60;

type Envelope<T> = {
  __axion: 1;
  schemaVersion: number;
  savedAt: number;
  expiresAt: number | null;
  data: T;
};

export type CacheSnapshot<T> = {
  data: T;
  schemaVersion: number;
  savedAt: number;
  expiresAt: number | null;
};

export type SnapshotReadOptions = {
  /** Reject snapshots saved more than this many ms ago. */
  maxAgeMs?: number;
  /** Optional type guard; returning false discards the entry. */
  validate?: (data: unknown) => boolean;
};

export type SnapshotWriteOptions = {
  /** Delete/ignore the entry after this many ms. Null = no hard expiry. */
  ttlMs?: number | null;
  schemaVersion?: number;
  maxChars?: number;
};

type IndexRow = { savedAt: number; size: number };

const mem = new Map<string, { env: Envelope<unknown>; size: number }>();

function getStorage(): Storage | null {
  try {
    if (typeof window === "undefined") return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

function isEnvelope(v: unknown): v is Envelope<unknown> {
  return (
    typeof v === "object" &&
    v !== null &&
    (v as { __axion?: unknown }).__axion === 1 &&
    typeof (v as { savedAt?: unknown }).savedAt === "number" &&
    "data" in (v as Record<string, unknown>)
  );
}

function readIndex(storage: Storage): Record<string, IndexRow> {
  try {
    const raw = storage.getItem(INDEX_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, IndexRow>;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeIndex(storage: Storage, index: Record<string, IndexRow>): void {
  try {
    storage.setItem(INDEX_KEY, JSON.stringify(index));
  } catch {
    /* index is a best-effort optimisation; never fail a cache write for it */
  }
}

function indexTotal(index: Record<string, IndexRow>): number {
  let total = 0;
  for (const row of Object.values(index)) total += row.size || 0;
  return total;
}

/** Remove the oldest entries (excluding `keep`) until under budget. */
function evictOldest(storage: Storage, index: Record<string, IndexRow>, keep: string, budget: number): void {
  let total = indexTotal(index);
  if (total <= budget) return;
  const rows = Object.entries(index)
    .filter(([k]) => k !== keep)
    .sort((a, b) => (a[1].savedAt || 0) - (b[1].savedAt || 0));
  for (const [key, row] of rows) {
    if (total <= budget) break;
    try {
      storage.removeItem(PREFIX + key);
    } catch {
      /* ignore */
    }
    total -= row.size || 0;
    delete index[key];
    mem.delete(key);
  }
}

function rememberMem(key: string, env: Envelope<unknown>, size: number): void {
  if (mem.size >= MAX_MEM_ENTRIES && !mem.has(key)) {
    // Drop the oldest memory entry (Map preserves insertion order).
    const oldest = mem.keys().next().value;
    if (oldest !== undefined) mem.delete(oldest);
  }
  mem.delete(key);
  mem.set(key, { env, size });
}

function parseEnvelope<T>(key: string, raw: string): Envelope<T> | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    getStorage()?.removeItem(PREFIX + key);
    return null;
  }
  if (!isEnvelope(parsed)) {
    // Legacy raw value written before envelopes existed. Only usable through
    // readCache (no age information), so wrap it with savedAt = 0.
    return { __axion: 1, schemaVersion: 0, savedAt: 0, expiresAt: null, data: parsed as T };
  }
  return parsed as Envelope<T>;
}

function envelopeUsable(env: Envelope<unknown>, opts?: SnapshotReadOptions): boolean {
  if (env.schemaVersion !== CACHE_SCHEMA_VERSION) return false;
  const now = Date.now();
  if (env.expiresAt !== null && env.expiresAt > 0 && env.expiresAt <= now) return false;
  if (opts?.maxAgeMs !== undefined && now - env.savedAt > opts.maxAgeMs) return false;
  if (opts?.validate && !opts.validate(env.data)) return false;
  return true;
}

/**
 * Read a validated snapshot. Returns null when missing, expired, older than
 * `maxAgeMs`, corrupt, from an incompatible schema, or failing `validate`.
 */
export function readSnapshot<T>(key: string, opts?: SnapshotReadOptions): CacheSnapshot<T> | null {
  const now = Date.now();
  const inMem = mem.get(key);
  if (inMem) {
    if (envelopeUsable(inMem.env, opts)) {
      const env = inMem.env as Envelope<T>;
      return { data: env.data, schemaVersion: env.schemaVersion, savedAt: env.savedAt, expiresAt: env.expiresAt };
    }
    // Expired or incompatible in memory: discard both copies so we do not
    // keep serving (or rehydrating) stale/incompatible data after a reload.
    const incompatible = inMem.env.schemaVersion !== CACHE_SCHEMA_VERSION;
    const expired = inMem.env.expiresAt !== null && inMem.env.expiresAt > 0 && inMem.env.expiresAt <= now;
    if (incompatible || expired) {
      mem.delete(key);
      try {
        getStorage()?.removeItem(PREFIX + key);
      } catch {
        /* ignore */
      }
    }
    return null;
  }

  const storage = getStorage();
  if (!storage) return null;
  let raw: string | null = null;
  try {
    raw = storage.getItem(PREFIX + key);
  } catch {
    return null;
  }
  if (!raw) return null;

  const env = parseEnvelope<T>(key, raw);
  if (!env) return null;
  if (env.schemaVersion !== CACHE_SCHEMA_VERSION || !envelopeUsable(env, opts)) {
    // Remove expired or incompatible entries so they cannot linger forever.
    if (env.schemaVersion !== CACHE_SCHEMA_VERSION || (env.expiresAt !== null && env.expiresAt > 0 && env.expiresAt <= now)) {
      try {
        storage.removeItem(PREFIX + key);
      } catch {
        /* ignore */
      }
    }
    return null;
  }
  rememberMem(key, env, raw.length);
  return { data: env.data, schemaVersion: env.schemaVersion, savedAt: env.savedAt, expiresAt: env.expiresAt };
}

/**
 * Persist a snapshot. Never throws. Returns true when it reached localStorage
 * (memory-only writes still return false so callers can log/ignore).
 */
export function writeSnapshot<T>(key: string, data: T, opts: SnapshotWriteOptions = {}): boolean {
  const maxChars = opts.maxChars ?? DEFAULT_MAX_ENTRY_CHARS;
  const schemaVersion = opts.schemaVersion ?? CACHE_SCHEMA_VERSION;
  const now = Date.now();
  const ttlMs = opts.ttlMs ?? null;
  const env: Envelope<T> = {
    __axion: 1,
    schemaVersion,
    savedAt: now,
    expiresAt: ttlMs !== null && Number.isFinite(ttlMs) ? now + Math.max(0, ttlMs) : null,
    data,
  };
  let serialized: string;
  try {
    serialized = JSON.stringify(env);
  } catch {
    return false;
  }
  if (typeof serialized !== "string" || serialized.length > maxChars) return false;

  rememberMem(key, env as Envelope<unknown>, serialized.length);

  const storage = getStorage();
  if (!storage) return false;
  const index = readIndex(storage);
  index[key] = { savedAt: now, size: serialized.length };
  evictOldest(storage, index, key, DEFAULT_MAX_TOTAL_CHARS - serialized.length);

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      storage.setItem(PREFIX + key, serialized);
      writeIndex(storage, index);
      return true;
    } catch {
      // Quota exceeded: evict the oldest half of the other entries and retry.
      const others = Object.entries(index)
        .filter(([k]) => k !== key)
        .sort((a, b) => (a[1].savedAt || 0) - (b[1].savedAt || 0));
      if (!others.length) break;
      const drop = Math.max(1, Math.ceil(others.length / 2));
      for (const [k] of others.slice(0, drop)) {
        try {
          storage.removeItem(PREFIX + k);
        } catch {
          /* ignore */
        }
        delete index[k];
        mem.delete(k);
      }
      writeIndex(storage, index);
    }
  }
  return false;
}

/** Remove a snapshot from both memory and storage. */
export function removeSnapshot(key: string): void {
  mem.delete(key);
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.removeItem(PREFIX + key);
    const index = readIndex(storage);
    if (key in index) {
      delete index[key];
      writeIndex(storage, index);
    }
  } catch {
    /* ignore */
  }
}

/** Remove every axion cache entry (useful for tests / hard reset). */
export function clearAxionCache(): void {
  mem.clear();
  const storage = getStorage();
  if (!storage) return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k && k.startsWith(PREFIX)) keys.push(k);
    }
    for (const k of keys) storage.removeItem(k);
  } catch {
    /* ignore */
  }
}

/** Diagnostics for tests and debugging. */
export function cacheStats(): { memEntries: number; storedEntries: number; storedChars: number } {
  const storage = getStorage();
  const index = storage ? readIndex(storage) : {};
  let storedEntries = 0;
  let storedChars = 0;
  if (storage) {
    for (const [k, row] of Object.entries(index)) {
      try {
        if (storage.getItem(PREFIX + k) !== null) {
          storedEntries++;
          storedChars += row.size || 0;
        }
      } catch {
        /* ignore */
      }
    }
  }
  return { memEntries: mem.size, storedEntries, storedChars };
}

// ─── Legacy API (broker-analysis / accumulation sections) ────────────────────

export function readCache<T>(key: string): T | null {
  if (mem.has(key)) {
    const env = mem.get(key)!.env;
    const now = Date.now();
    if (env.expiresAt !== null && env.expiresAt <= now) {
      mem.delete(key);
      return null;
    }
    return env.data as T;
  }
  const storage = getStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(PREFIX + key);
    if (!raw) return null;
    const env = parseEnvelope<T>(key, raw);
    if (!env) return null;
    const now = Date.now();
    if (env.expiresAt !== null && env.expiresAt > 0 && env.expiresAt <= now) {
      storage.removeItem(PREFIX + key);
      return null;
    }
    rememberMem(key, env, raw.length);
    return env.data as T;
  } catch {
    return null;
  }
}

export function writeCache<T>(key: string, value: T): void {
  writeSnapshot(key, value, { ttlMs: null });
}
