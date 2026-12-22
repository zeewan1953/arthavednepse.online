"use client";

/**
 * Market state cache in IndexedDB.
 *
 * Structure only — no tokens, no credentials, no personal data. One record
 * holds the last validated snapshot plus the sequence number it belongs to.
 * A record is only restored when it passes validation and is younger than
 * MAX_AGE_MS; older records are deleted. Every write is versioned, so a
 * change to the shape discards old records instead of rendering them.
 */

export type CachedFields = {
  ltp: number | null;
  pct: number | null;
  volume: number | null;
  value: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
};

export type MarketCacheRecord = {
  key: string;
  version: number;
  schema: number;
  savedAt: number;
  sequence: number;
  tradeDate: string | null;
  source: string;
  rows: Record<string, CachedFields>;
};

const DB_NAME = "ax-market-state";
const STORE = "state";
const KEY = "market:v1";
const SCHEMA = 1;
export const MARKET_CACHE_MAX_AGE_MS = 10 * 60_000;

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDB(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "key" });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

function isFields(v: unknown): v is CachedFields {
  if (!v || typeof v !== "object") return false;
  const f = v as Record<string, unknown>;
  for (const k of ["ltp", "pct", "volume", "value", "open", "high", "low"]) {
    if (!(k in f)) return false;
    if (f[k] !== null && typeof f[k] !== "number") return false;
  }
  return true;
}

export function isValidRecord(v: unknown): v is MarketCacheRecord {
  if (!v || typeof v !== "object") return false;
  const r = v as Partial<MarketCacheRecord>;
  if (r.schema !== SCHEMA) return false;
  if (typeof r.savedAt !== "number" || typeof r.sequence !== "number") return false;
  if (!r.rows || typeof r.rows !== "object") return false;
  const rows = r.rows as Record<string, unknown>;
  const keys = Object.keys(rows);
  if (keys.length === 0) return false;
  for (const k of keys) if (!isFields(rows[k])) return false;
  return true;
}

/** Read the cached state. Returns null when missing, stale or invalid. */
export async function readMarketCache(): Promise<MarketCacheRecord | null> {
  const db = await openDB();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, "readonly");
      const req = tx.objectStore(STORE).get(KEY);
      req.onsuccess = () => {
        const row = req.result as unknown;
        if (!isValidRecord(row)) {
          if (row) {
            try {
              db.transaction(STORE, "readwrite").objectStore(STORE).delete(KEY);
            } catch {
              /* ignore */
            }
          }
          resolve(null);
          return;
        }
        if (Date.now() - row.savedAt > MARKET_CACHE_MAX_AGE_MS) {
          try {
            db.transaction(STORE, "readwrite").objectStore(STORE).delete(KEY);
          } catch {
            /* ignore */
          }
          resolve(null);
          return;
        }
        resolve(row);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function put(record: MarketCacheRecord): Promise<boolean> {
  const db = await openDB();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(record);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

/**
 * Persist the state. A quota failure deletes the record and retries once with
 * the same data, so a full disk never breaks the page.
 */
export async function writeMarketCache(record: Omit<MarketCacheRecord, "key" | "schema" | "version">): Promise<boolean> {
  const full: MarketCacheRecord = { ...record, key: KEY, schema: SCHEMA, version: 1 };
  if (!isValidRecord(full)) return false;
  const ok = await put(full);
  if (ok) return true;
  const db = await openDB();
  if (!db) return false;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).delete(KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
  return put(full);
}

export async function clearMarketCache(): Promise<void> {
  const db = await openDB();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).delete(KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}
