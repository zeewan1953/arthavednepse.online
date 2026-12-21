type Entry<T> = { value: T; expires: number };
const store = new Map<string, Entry<unknown>>();

export function getCached<T>(key: string): T | null {
  const e = store.get(key);
  if (!e) return null;
  if (Date.now() > e.expires) { store.delete(key); return null; }
  return e.value as T;
}

export function setCached<T>(key: string, value: T, ttlMs: number): void {
  store.set(key, { value, expires: Date.now() + ttlMs });
}

export function clearCached(key?: string): void {
  if (key) store.delete(key); else store.clear();
}
