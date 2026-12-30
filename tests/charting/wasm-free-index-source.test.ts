import { describe, expect, test } from "vitest";
import { bucketMinuteRows } from "@/lib/charting/intraday-points";

// ShareHub index candles carry real volume; the WASM-free path must preserve it.
describe("WASM-free NEPSE index source (ShareHub candles)", () => {
  test("ShareHub index candles bucket to session-anchored bars with volume", () => {
    // 11:00-11:04 NPT, 1m candles, each with volume 100.
    const rows = Array.from({ length: 5 }, (_, i) => {
      const c = 2000 + i;
      const ts = Math.floor(Date.UTC(2026, 11, 7) / 1000) + (11 * 60 + i) * 60 - 20700;
      return { ts, open: c, high: c + 1, low: c - 1, close: c, volume: 100 };
    });
    const bars5 = bucketMinuteRows(rows, 5);
    expect(bars5).toHaveLength(1);
    expect(bars5[0].v).toBe(500);
    expect(bars5[0].o).toBe(2000);
    expect(bars5[0].c).toBe(2004);
    // 11:00 NPT anchor = 05:15 UTC.
    expect(new Date(bars5[0].t * 1000).toISOString()).toBe("2026-12-07T05:15:00.000Z");
  });

  test("empty ShareHub response yields no bars (no fabrication)", () => {
    expect(bucketMinuteRows([], 5)).toEqual([]);
  });
});
