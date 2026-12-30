import { describe, expect, test } from "vitest";
import { normalizeIndexSymbol as canonicalSymbol } from "@/lib/charting/intraday-points";
import { mergeIntradayCandles } from "@/lib/charting/intraday-points";

describe("NEPSE index storage key consistency", () => {
  test("canonicalSymbol maps every index alias to NEPSE INDEX", () => {
    expect(canonicalSymbol("NEPSE")).toBe("NEPSE INDEX");
    expect(canonicalSymbol("NEPSE:INDEX")).toBe("NEPSE INDEX");
    expect(canonicalSymbol(" nepse ")).toBe("NEPSE INDEX");
    expect(canonicalSymbol("NEPSE INDEX")).toBe("NEPSE INDEX");
    // Stock symbols are untouched.
    expect(canonicalSymbol("NABIL")).toBe("NABIL");
    expect(canonicalSymbol("NABIL:FOO")).toBe("NABIL:FOO");
  });

  test("mergeIntradayCandles dedups by timestamp and prefers canonical", () => {
    const legacy = [
      { ts: 100, open: 1, high: 2, low: 0.5, close: 1.5, volume: 10 },
      { ts: 200, open: 3, high: 4, low: 2.5, close: 3.5, volume: 20 },
    ];
    const canonical = [
      { ts: 200, open: 3.1, high: 4.1, low: 2.6, close: 3.6, volume: 21 }, // overrides legacy
      { ts: 300, open: 5, high: 6, low: 4.5, close: 5.5, volume: 30 },
    ];
    const merged = mergeIntradayCandles(canonical, legacy);
    expect(merged).toHaveLength(3);
    expect(merged.map((b) => b.ts)).toEqual([100, 200, 300]);
    // canonical wins on conflict at ts=200
    expect(merged[1].close).toBe(3.6);
    expect(merged[1].volume).toBe(21);
    // legacy-only ts=100 preserved with OHLCV
    expect(merged[0]).toMatchObject({ ts: 100, close: 1.5, volume: 10 });
  });

  test("merge keeps OHLC and volume values intact", () => {
    const a = [{ ts: 5, open: 10, high: 12, low: 9, close: 11, volume: 5 }];
    const b: typeof a = [];
    const merged = mergeIntradayCandles(a, b);
    expect(merged).toHaveLength(1);
    expect(merged[0]).toEqual(a[0]);
  });

  test("no duplicate timestamps after merge", () => {
    const base = [{ ts: 1, open: 1, high: 1, low: 1, close: 1, volume: null }];
    const same = [{ ts: 1, open: 2, high: 2, low: 2, close: 2, volume: 7 }];
    expect(mergeIntradayCandles(same, base)).toHaveLength(1);
  });
});
