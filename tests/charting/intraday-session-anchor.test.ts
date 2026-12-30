import { describe, expect, test } from "vitest";
import { bucketPoints, bucketMinuteRows, isSessionBucket } from "@/lib/charting/intraday-points";
import { nptDayKey } from "@/lib/charting/intraday-calendar";

// NPT wall time -> epoch sec. 2026-12-07 is a Monday (trading day).
function npt(date: string, mins: number): number {
  const [Y, M, D] = date.split("-").map(Number);
  return Math.floor(Date.UTC(Y, M - 1, D) / 1000) + mins * 60 - 20700;
}
const mins = (h: number, m = 0) => h * 60 + m;

// One price point per session minute for a full day (11:00-14:59 NPT).
function fullDay(date = "2026-12-07", startMin = mins(11), count = 240) {
  return Array.from({ length: count }, (_, i) => [npt(date, startMin + i), 100 + i * 0.1] as [number, number]);
}

describe("Intraday NEPSE session anchor (11:00 Asia/Kathmandu)", () => {
  test("11:00 NPT session opening equals 05:15 UTC", () => {
    const t = npt("2026-12-07", mins(11));
    expect(new Date(t * 1000).toISOString()).toBe("2026-12-07T05:15:00.000Z");
    const bars = bucketPoints(fullDay(), 5);
    expect(bars[0].t).toBe(t);
    expect(isSessionBucket(bars[0].t, 5)).toBe(true);
  });

  test("every supported timeframe has correct bucket count and first bucket at 11:00 NPT", () => {
    const open = npt("2026-12-07", mins(11));
    const cases: Array<[number, number, number]> = [
      // minutes, bucket count, last bucket start offset (minutes from open)
      [1, 240, 239],
      [3, 80, 237],
      [5, 48, 235],
      [10, 24, 230],
      [15, 16, 225],
      [30, 8, 210],
      [60, 4, 180],
    ];
    for (const [m, count, lastOffset] of cases) {
      const bars = bucketPoints(fullDay(), m);
      expect(bars).toHaveLength(count);
      expect(bars[0].t).toBe(open);
      expect(bars[bars.length - 1].t).toBe(open + lastOffset * 60);
      // No duplicates; every bucket is a real session-aligned start.
      expect(new Set(bars.map((b) => b.t)).size).toBe(bars.length);
      for (const b of bars) expect(isSessionBucket(b.t, m)).toBe(true);
    }
  });

  test("60m buckets are exactly 11/12/13/14 NPT", () => {
    const bars = bucketPoints(fullDay(), 60);
    expect(bars.map((b) => b.t)).toEqual([
      npt("2026-12-07", mins(11)),
      npt("2026-12-07", mins(12)),
      npt("2026-12-07", mins(13)),
      npt("2026-12-07", mins(14)),
    ]);
  });

  test("no candle is created outside 11:00-15:00 or on closed days", () => {
    const points: Array<[number, number]> = [
      [npt("2026-12-07", mins(10, 59)), 50], // before open
      [npt("2026-12-07", mins(11, 0)), 100],
      [npt("2026-12-07", mins(15, 0)), 101], // at close (excluded)
      [npt("2026-12-07", mins(15, 1)), 102], // after close
      [npt("2026-12-05", mins(12, 0)), 200], // Saturday
      [npt("2026-12-25", mins(12, 0)), 200], // Christmas (holiday)
    ];
    const bars = bucketPoints(points, 5);
    expect(bars).toHaveLength(1);
    expect(bars[0].t).toBe(npt("2026-12-07", mins(11)));
    expect(bars[0].o).toBe(100);
  });

  test("trading-date transition keeps buckets inside the correct NPT day", () => {
    const points: Array<[number, number]> = [
      [npt("2026-12-07", mins(14, 59)), 110],
      [npt("2026-12-08", mins(11, 0)), 120],
    ];
    const bars = bucketPoints(points, 60);
    expect(bars).toHaveLength(2);
    expect(nptDayKey(bars[0].t)).toBe("2026-12-07");
    expect(nptDayKey(bars[1].t)).toBe("2026-12-08");
  });

  test("out-of-order events give the same candles in time order", () => {
    const ordered = fullDay();
    const shuffled = [...ordered].reverse();
    const a = bucketPoints(ordered, 15);
    const b = bucketPoints(shuffled, 15);
    expect(b).toEqual(a);
    // Open is the earliest minute's price, close is the latest minute's price.
    expect(a[0].o).toBeCloseTo(100, 6);
    expect(a[0].c).toBeCloseTo(100 + 14 * 0.1, 6);
    expect(a[15].c).toBeCloseTo(100 + 239 * 0.1, 6);
  });

  test("bucketMinuteRows re-buckets stored 1m candles to 5m with correct OHLCV", () => {
    const rows = Array.from({ length: 15 }, (_, i) => {
      const c = 200 + i;
      return { ts: npt("2026-12-07", mins(11) + i), open: c, high: c + 2, low: c - 2, close: c, volume: 10 };
    });
    const bars = bucketMinuteRows(rows, 5);
    expect(bars).toHaveLength(3);
    expect(bars[0].o).toBe(200);
    expect(bars[0].c).toBe(204);
    expect(bars[0].h).toBe(206);
    expect(bars[0].l).toBe(198);
    expect(bars[0].v).toBe(50);
    expect(bars[0].t).toBe(npt("2026-12-07", mins(11)));
  });

  test("non-aligned timestamp is not accepted as a session bucket", () => {
    expect(isSessionBucket(npt("2026-12-07", mins(11, 1)), 5)).toBe(false);
    expect(isSessionBucket(npt("2026-12-07", mins(11, 0)), 5)).toBe(true);
  });
});
