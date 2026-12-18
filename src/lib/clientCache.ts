"use client";

// Small client-side cache: memory (fast) + localStorage (survives reload).
// Used by broker-analysis sections so old data stays visible while a fresh
// request is in flight or when the request fails.

const mem = new Map<string, unknown>();
const PREFIX = "axion:cache:";

export function readCache<T>(key: string): T | null {
  if (mem.has(key)) return mem.get(key) as T;
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(PREFIX + key);
    if (!raw) return null;
    const v = JSON.parse(raw) as T;
    mem.set(key, v);
    return v;
  } catch {
    return null;
  }
}

export function writeCache<T>(key: string, value: T): void {
  mem.set(key, value);
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    /* ignore quota / serialization errors */
  }
}
