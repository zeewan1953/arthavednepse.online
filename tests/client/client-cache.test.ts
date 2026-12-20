import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

class FakeStorage implements Storage {
  private map = new Map<string, string>();
  quotaChars = Number.POSITIVE_INFINITY;
  get length() { return this.map.size; }
  clear() { this.map.clear(); }
  getItem(key: string) { return this.map.has(key) ? this.map.get(key)! : null; }
  key(index: number) { return Array.from(this.map.keys())[index] ?? null; }
  removeItem(key: string) { this.map.delete(key); }
  setItem(key: string, value: string) {
    let total = key.length + value.length;
    for (const [k, v] of this.map) if (k !== key) total += k.length + v.length;
    if (total > this.quotaChars) {
      const err = new Error("QuotaExceededError");
      err.name = "QuotaExceededError";
      throw err;
    }
    this.map.set(key, value);
  }
  dump() { return Object.fromEntries(this.map); }
}

let storage: FakeStorage;

async function load() {
  vi.resetModules();
  return import("@/lib/clientCache");
}

beforeEach(() => {
  storage = new FakeStorage();
  (globalThis as unknown as { window: unknown }).window = { localStorage: storage };
});

afterEach(() => {
  delete (globalThis as unknown as { window?: unknown }).window;
  vi.restoreAllMocks();
});

describe("clientCache snapshots", () => {
  it("round-trips a snapshot with savedAt / expiresAt metadata", async () => {
    const { writeSnapshot, readSnapshot } = await load();
    const ok = writeSnapshot("k1", { hello: "world" }, { ttlMs: 60_000 });
    expect(ok).toBe(true);
    const snap = readSnapshot<{ hello: string }>("k1");
    expect(snap?.data).toEqual({ hello: "world" });
    expect(snap?.schemaVersion).toBe(1);
    expect(snap?.expiresAt).toBe((snap?.savedAt ?? 0) + 60_000);
  });

  it("returns null and removes storage entry once expired", async () => {
    const { writeSnapshot, readSnapshot } = await load();
    const base = 1_700_000_000_000;
    vi.spyOn(Date, "now").mockReturnValue(base);
    writeSnapshot("expiring", { a: 1 }, { ttlMs: 1_000 });
    expect(readSnapshot("expiring")?.data).toEqual({ a: 1 });

    vi.spyOn(Date, "now").mockReturnValue(base + 1_001);
    // Read from a fresh module (no memory copy) to exercise localStorage expiry.
    const fresh = await load();
    expect(fresh.readSnapshot("expiring")).toBeNull();
    expect(storage.getItem("axion:cache:expiring")).toBeNull();
  });

  it("enforces maxAgeMs even when the entry has no hard TTL", async () => {
    const { writeSnapshot, readSnapshot } = await load();
    const base = 1_700_000_000_000;
    vi.spyOn(Date, "now").mockReturnValue(base);
    writeSnapshot("aged", { a: 1 }, { ttlMs: null });
    vi.spyOn(Date, "now").mockReturnValue(base + 20_000);
    expect(readSnapshot("aged", { maxAgeMs: 10_000 })).toBeNull();
    expect(readSnapshot("aged", { maxAgeMs: 30_000 })?.data).toEqual({ a: 1 });
  });

  it("discards corrupt JSON and incompatible schema versions", async () => {
    const { readSnapshot, writeSnapshot } = await load();
    storage.setItem("axion:cache:corrupt", "{not json");
    expect(readSnapshot("corrupt")).toBeNull();
    expect(storage.getItem("axion:cache:corrupt")).toBeNull();

    writeSnapshot("old-schema", { a: 1 }, { schemaVersion: 0 });
    expect(readSnapshot("old-schema")).toBeNull();
    expect(storage.getItem("axion:cache:old-schema")).toBeNull();
  });

  it("respects validate() and rejects oversized entries", async () => {
    const { readSnapshot, writeSnapshot } = await load();
    writeSnapshot("shape", { list: [] }, { ttlMs: 60_000 });
    expect(readSnapshot("shape", { validate: (d) => Array.isArray((d as { list: string[] }).list) && (d as { list: string[] }).list.length > 0 })).toBeNull();

    const ok = writeSnapshot("huge", { blob: "x".repeat(500_000) }, { maxChars: 1_000 });
    expect(ok).toBe(false);
    expect(readSnapshot("huge")).toBeNull();
  });

  it("evicts oldest entries to stay inside the storage budget", async () => {
    const { writeSnapshot, readSnapshot, cacheStats } = await load();
    const blob = "y".repeat(199_000);
    for (let i = 0; i < 20; i++) {
      expect(writeSnapshot(`entry-${i}`, { blob }, { ttlMs: 60_000 })).toBe(true);
    }
    // 20 * ~200k chars would be ~4MB; the budget is ~3.5MB so the oldest are gone.
    expect(readSnapshot("entry-0")).toBeNull();
    expect(readSnapshot("entry-19")?.data).toBeTruthy();
    const stats = cacheStats();
    expect(stats.storedChars).toBeLessThanOrEqual(3_500_000);
  });

  it("survives a quota error by evicting older entries and never throws", async () => {
    const { writeSnapshot, readSnapshot } = await load();
    storage.quotaChars = 450_000;
    expect(writeSnapshot("q1", { blob: "a".repeat(200_000) }, { ttlMs: 60_000 })).toBe(true);
    expect(writeSnapshot("q2", { blob: "b".repeat(200_000) }, { ttlMs: 60_000 })).toBe(true);
    // Third write exceeds quota: older entries get evicted and the write succeeds.
    expect(writeSnapshot("q3", { blob: "c".repeat(200_000) }, { ttlMs: 60_000 })).toBe(true);
    expect(readSnapshot("q3")?.data).toBeTruthy();
    expect(readSnapshot("q1")).toBeNull();
  });

  it("keeps the legacy readCache/writeCache API working", async () => {
    const { writeCache, readCache, clearAxionCache } = await load();
    writeCache("legacy-key", { rows: [1, 2, 3] });
    expect(readCache<{ rows: number[] }>("legacy-key")).toEqual({ rows: [1, 2, 3] });
    expect(storage.getItem("axion:cache:legacy-key")).toBeTruthy();
    clearAxionCache();
    expect(readCache("legacy-key")).toBeNull();
  });

  it("still works without localStorage (memory only)", async () => {
    delete (globalThis as unknown as { window?: unknown }).window;
    const { writeSnapshot, readSnapshot } = await load();
    expect(writeSnapshot("mem", { a: 1 }, { ttlMs: 60_000 })).toBe(false);
    expect(readSnapshot("mem")?.data).toEqual({ a: 1 });
  });
});
