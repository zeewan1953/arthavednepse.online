import { describe, expect, test } from "vitest";
import {
  aggregateRealIntraday,
  isNepseSessionMinute,
  isSessionAlignedBar,
  nptDayKey,
} from "@/lib/charting/intraday-calendar";

// NPT wall time -> epoch sec. Mon 2026-12-07 is a trading day.
function npt(date: string, mins: number): number {
  const [Y, M, D] = date.split("-").map(Number);
  return Math.floor(Date.UTC(Y, M - 1, D) / 1000) + mins * 60 - 20700;
}
const mins = (h: number, m = 0) => h * 60 + m;

function minute(date: string, startMin: number, n: number, p = 100) {
  return Array.from({ length: n }, (_, i) => {
    const ts = npt(date, startMin + i);
    const c = p + i * 0.1;
    return { ts, open: c, high: c + 0.5, low: c - 0.5, close: c, volume: 10 };
  });
}

describe("Nepse intraday calendar (hourly aligned, real-only)", () => {
  test("hourly buckets are exactly 11/12/13/14 NPT", () => {
    const rows = minute("2026-12-07", mins(11), 240);
    const bars = aggregateRealIntraday(rows, 60);
    expect(bars).toHaveLength(4);
    expect(bars.map((b) => b.t)).toEqual([
      npt("2026-12-07", mins(11)),
      npt("2026-12-07", mins(12)),
      npt("2026-12-07", mins(13)),
      npt("2026-12-07", mins(14)),
    ]);
    for (const b of bars) expect(isSessionAlignedBar(b.t, 60)).toBe(true);
  });

  test("15m and 30m nest inside the hourly calendar", () => {
    const rows = minute("2026-12-07", mins(11), 240);
    const b15 = aggregateRealIntraday(rows, 15);
    expect(b15).toHaveLength(16);
    expect(b15[0].t).toBe(npt("2026-12-07", mins(11)));
    expect(b15[15].t).toBe(npt("2026-12-07", mins(14, 45)));
    expect(aggregateRealIntraday(rows, 30)).toHaveLength(8);
  });

  test("no real data -> no bars (never fabricated)", () => {
    expect(aggregateRealIntraday([], 15)).toEqual([]);
    expect(aggregateRealIntraday([], 60)).toEqual([]);
    // Only a partial day: only those buckets exist, nothing padded to 16/4.
    const partial = aggregateRealIntraday(minute("2026-12-07", mins(11), 30), 15);
    expect(partial).toHaveLength(2);
  });

  test("weekend, holiday and out-of-session minutes drop out", () => {
    // Sat 2026-12-05, Sun 2026-12-06 are closed; 2026-12-25 (Fri) is Christmas.
    expect(isNepseSessionMinute(npt("2026-12-05", mins(12)))).toBe(false);
    expect(isNepseSessionMinute(npt("2026-12-06", mins(12)))).toBe(false);
    expect(isNepseSessionMinute(npt("2026-12-25", mins(12)))).toBe(false);
    expect(isNepseSessionMinute(npt("2026-12-07", mins(10, 59)))).toBe(false);
    expect(isNepseSessionMinute(npt("2026-12-07", mins(15)))).toBe(false);
    expect(isNepseSessionMinute(npt("2026-12-07", mins(11)))).toBe(true);
    const mixed = [
      ...minute("2026-12-05", mins(11), 60),
      ...minute("2026-12-07", mins(11), 60),
    ];
    const bars = aggregateRealIntraday(mixed, 60);
    expect(bars).toHaveLength(1);
    expect(nptDayKey(bars[0].t)).toBe("2026-12-07");
  });

  test("prefix stability: earlier completed buckets never change", () => {
    const rows = minute("2026-12-07", mins(11), 240);
    const full = aggregateRealIntraday(rows, 60);
    const prefix = aggregateRealIntraday(rows.slice(0, 130), 60);
    // First (completed) hourly bucket is identical; the still-open second
    // bucket may differ in close/high/low/volume until it completes.
    expect(prefix[0]).toEqual(full[0]);
    expect(prefix[1].t).toBe(full[1].t);
    expect(prefix[1].o).toBe(full[1].o);
  });
});
