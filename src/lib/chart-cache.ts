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
  return `chart:${symbol.trim().toUpperCase()}:${resolution}:${adjust}:${CACHE_VERSION}`;
}

/**
 * Structural validation for a cached UDF payload. Every cached entry is
 * checked before being handed to the chart: it must be an "ok" payload whose
 * t/o/h/l/c arrays all exist, have the same non-zero length, and every candle
 * must be finite and positive with a valid high/low envelope. A corrupt entry
 * is treated as a cache miss (never rendered, never crashes the chart).
 */
export function isValidCachedPayload(data: unknown): data is CachedPayload {
  if (!data || typeof data !== "object") return false;
  const p = data as Partial<CachedPayload>;
  if (p.s !== "ok") return false;
  const t = p.t, o = p.o, h = p.h, l = p.l, c = p.c;
  if (!Array.isArray(t) || !Array.isArray(o) || !Array.isArray(h) || !Array.isArray(l) || !Array.isArray(c)) return false;
  const n = t.length;
  if (n === 0 || o.length !== n || h.length !== n || l.length !== n || c.length !== n) return false;
  if (p.v !== undefined && (!Array.isArray(p.v) || p.v.length !== n)) return false;
  for (let i = 0; i < n; i++) {
    const tv = t[i], ov = o[i], hv = h[i], lv = l[i], cv = c[i];
    if (![tv, ov, hv, lv, cv].every((x) => typeof x === "number" && Number.isFinite(x) && x > 0)) return false;
    if (hv < Math.max(ov, cv) || lv > Math.min(ov, cv) || hv < lv) return false;
    if (p.v !== undefined && (typeof p.v[i] !== "number" || !Number.isFinite(p.v[i]))) return false;
  }
  return true;
}

/**
 * Stable in-memory cache key for a UDF history URL. The request window
 * (from/to) changes on every tick, so it is excluded; symbol, resolution,
 * adjust and countback identify the series and its length.
 */
export function chartHistKey(url: string): string {
  try {
    const u = new URL(url, "http://chart.local");
    const p = u.searchParams;
    return `hist:${p.get("symbol") ?? ""}:${p.get("resolution") ?? ""}:${p.get("adjust") ?? ""}:${p.get("countback") ?? ""}`;
  } catch {
    return `hist:${url}`;
  }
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
        const row = req.result as { data?: unknown } | undefined;
        if (row && isValidCachedPayload(row.data)) resolve(row.data);
        else {
          // Corrupt / incompatible row: drop it so it is never served again.
          if (row) {
            try {
              db.transaction(STORE, "readwrite").objectStore(STORE).delete(key);
            } catch { /* ignore */ }
          }
          resolve(null);
        }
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
  // Never persist a payload the reader would reject.
  if (!isValidCachedPayload(data)) return;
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
