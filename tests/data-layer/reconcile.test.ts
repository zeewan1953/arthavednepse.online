import { describe, it, expect } from "vitest";
import {
  stableChecksum, canonicalJson, idempotencyKey, recordKey,
  diffSnapshot, classifyFeed, retryGate, cacheKey,
} from "@/lib/data-layer/reconcile";

describe("data-layer reconcile", () => {
  it("canonical json is key-order independent", () => {
    expect(canonicalJson({ b: 2, a: 1 })).toBe(canonicalJson({ a: 1, b: 2 }));
  });

  it("checksum is stable and differs for different data", () => {
    const a = stableChecksum({ symbol: "NABIL", eps: 20 });
    const b = stableChecksum({ eps: 20, symbol: "NABIL" });
    const c = stableChecksum({ symbol: "NABIL", eps: 21 });
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });

  it("idempotency key ignores retries with the same payload", () => {
    const p = { symbol: "NABIL", eps: 20 };
    expect(recordKey("nepse", "fundamental", "2026-12-19", p))
      .toBe(recordKey("nepse", "fundamental", "2026-12-19", { eps: 20, symbol: "NABIL" }));
  });

  it("diffs by key and reports only changes", () => {
    const key = (r: any) => r.symbol;
    const prev = [{ symbol: "A", close: 10 }, { symbol: "B", close: 20 }];
    const next = [{ symbol: "A", close: 11 }, { symbol: "B", close: 20 }, { symbol: "C", close: 30 }];
    const d = diffSnapshot(prev, next, key);
    expect(d.inserted.map((r) => r.symbol)).toEqual(["C"]);
    expect(d.updated.map((r) => r.symbol)).toEqual(["A"]);
    expect(d.unchanged.map((r) => r.symbol)).toEqual(["B"]);
    expect(d.removedKeys).toEqual([]);
  });

  it("reports removed keys without inventing rows", () => {
    const d = diffSnapshot([{ symbol: "A" }], [{ symbol: "B" }], (r: any) => r.symbol);
    expect(d.inserted.map((r) => r.symbol)).toEqual(["B"]);
    expect(d.removedKeys).toEqual(["A"]);
  });

  it("classifies feed states", () => {
    const now = 1_000_000;
    expect(classifyFeed({ lastSuccessTs: now - 1000, nowTs: now, maxAgeMs: 10_000 })).toBe("OK");
    expect(classifyFeed({ lastSuccessTs: now - 20_000, nowTs: now, maxAgeMs: 10_000 })).toBe("STALE");
    expect(classifyFeed({ lastSuccessTs: null, nowTs: now, maxAgeMs: 10_000, lastError: "fetch failed" })).toBe("API_DROP");
    expect(classifyFeed({ lastSuccessTs: null, nowTs: now, maxAgeMs: 10_000 })).toBe("NO_DATA");
    expect(classifyFeed({ lastSuccessTs: now - 1000, nowTs: now, maxAgeMs: 10_000, rowCount: 0 })).toBe("NO_DATA");
  });

  it("stops retry plans at the sample gate", () => {
    expect(retryGate("STALE", 0).allow).toBe(true);
    expect(retryGate("STALE", 5).allow).toBe(false);
    expect(retryGate("NO_DATA", 1).allow).toBe(false);
    expect(retryGate("OK", 0).allow).toBe(false);
  });

  it("builds cache keys deterministically", () => {
    expect(cacheKey("fundamental", "NABIL", "2026-12-19")).toBe("fundamental:NABIL:2026-12-19");
    expect(idempotencyKey(["a", "b"])).toBe("a|b");
  });
});
