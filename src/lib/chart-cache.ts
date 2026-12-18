"use client";

/**
 * Chart Local-First Cache (IndexedDB, L2)
 *
 * Stores validated chart payloads per symbol / timeframe / adjust so the
 * chart renders instantly after a refresh, navigation or app reopen — before
 * the network answers. Outside the market data stays valid, so it is kept.
 *
 * Key: chart:{symbol}:{resolution}:{adjust}:v1
 * Value: { key, ts, data } where data is a UDF-style payload {s,t,o,h,l,c,v,no_volume}
 */

export type CachedPayload = {
  s: string;
  t?: number[];
  o?: number[];
  h?: number[];
  l?: number[];
  c?: number[];
  v?: number[];
  no_volume?: boolean;
};

const DB_NAME = "ax-chart-cache";
const STORE = "charts";
const CACHE_VERSION = "v1";
const MAX_ENTRIES = 120;

export function chartCacheKey(symbol: string, resolution: string, adjust: string): string {
  return `chart:${symbol.toUpperCase()}:${resolution}:${adjust}:${CACHE_VERSION}`;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDB(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) {
          db.createObjectStore(STORE, { keyPath: "key" });
        }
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

export async function readChartCache(key: string): Promise<CachedPayload | null> {
  const db = await openDB();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, "readonly");
      const req = tx.objectStore(STORE).get(key);
      req.onsuccess = () => {
        const row = req.result as { data?: CachedPayload } | undefined;
        if (row?.data && Array.isArray(row.data.t) && row.data.t.length) resolve(row.data);
        else resolve(null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function put(db: IDBDatabase, key: string, data: CachedPayload): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put({ key, ts: Date.now(), data });
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

/** Remove the oldest entries so the store never grows without bound. */
export async function pruneChartCache(maxEntries = MAX_ENTRIES): Promise<void> {
  const db = await openDB();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const req = store.getAll();
      req.onsuccess = () => {
        const rows = (req.result as Array<{ key: string; ts: number }>) ?? [];
        if (rows.length > maxEntries) {
          rows.sort((a, b) => (a.ts ?? 0) - (b.ts ?? 0));
          for (const r of rows.slice(0, rows.length - maxEntries)) store.delete(r.key);
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function writeChartCache(key: string, data: CachedPayload): Promise<void> {
  if (!data || data.s !== "ok" || !Array.isArray(data.t) || !data.t.length) return;
  const db = await openDB();
  if (!db) return;
  const ok = await put(db, key, data);
  if (!ok) {
    // Likely quota exceeded: prune old entries and retry once.
    await pruneChartCache(Math.floor(MAX_ENTRIES / 2));
    await put(db, key, data);
  }
  void pruneChartCache();
}

/** Drop legacy version entries (different CACHE_VERSION prefix). */
export async function purgeOldCacheVersions(): Promise<void> {
  const db = await openDB();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const req = store.getAllKeys();
      req.onsuccess = () => {
        for (const k of (req.result as string[]) ?? []) {
          if (typeof k === "string" && k.startsWith("chart:") && !k.endsWith(`:${CACHE_VERSION}`)) {
            store.delete(k);
          }
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}
