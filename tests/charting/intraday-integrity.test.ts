import { describe, expect, test } from "vitest";
import { aggregateRealIntraday } from "@/lib/charting/intraday-calendar";
import { looksTruncated, normalizeIndexKey, nullifyUnknownVolume } from "@/lib/charting/intraday-integrity";

// NPT wall time -> epoch sec. Mon 2026-12-07 is a trading day.
function npt(date: string, mins: number): number {
  const [Y, M, D] = date.split("-").map(Number);
  return Math.floor(Date.UTC(Y, M - 1, D) / 1000) + mins * 60 - 20700;
}
const mins = (h: number, m = 0) => h * 60 + m;

describe("index day bars match the intraday symbols", () => {
  test("NEPSE Index and NEPSE INDEX give one key", () => {
    expect(normalizeIndexKey("NEPSE Index")).toBe(normalizeIndexKey("NEPSE INDEX"));
    expect(normalizeIndexKey("Banking SubIndex")).toBe(normalizeIndexKey("BANKING SUBINDEX"));
    expect(normalizeIndexKey("HydroPower Index")).toBe(normalizeIndexKey("HYDROPOWER INDEX"));
    expect(normalizeIndexKey("NEPSE Index")).not.toBe(normalizeIndexKey("Sensitive Index"));
  });
});

describe("session truncation check", () => {
  const noon = npt("2026-12-07", mins(12)); // 12:00 NPT, session open

  test("a minute two minutes old is normal", () => {
    expect(looksTruncated(noon - 60, noon)).toBe(false);
    expect(looksTruncated(noon - 120, noon)).toBe(false);
    expect(looksTruncated(noon - 180, noon)).toBe(true);
  });

  test("a big hole in an open session is truncated", () => {
    expect(looksTruncated(npt("2026-12-07", mins(11, 10)), noon)).toBe(true);
  });

  test("outside the session nothing is truncated", () => {
    const afterClose = npt("2026-12-07", mins(16));
    expect(looksTruncated(npt("2026-12-07", mins(13)), afterClose)).toBe(false);
    expect(looksTruncated(null, noon)).toBe(true);
  });
});

describe("15m candles stay accurate", () => {
  test("open/high/low/close/volume come from the real minutes", () => {
    const rows = [
      { ts: npt("2026-12-07", mins(11, 0)), open: 100, high: 101, low: 99.5, close: 100.5, volume: 10 },
      { ts: npt("2026-12-07", mins(11, 5)), open: 100.5, high: 103, low: 100, close: 102, volume: 30 },
      { ts: npt("2026-12-07", mins(11, 14)), open: 102, high: 102.5, low: 101, close: 101.5, volume: 5 },
      { ts: npt("2026-12-07", mins(11, 15)), open: 101.5, high: 102, low: 101, close: 101.8, volume: 7 },
    ];
    const bars = aggregateRealIntraday(rows, 15);
    expect(bars).toHaveLength(2);
    expect(bars[0]).toMatchObject({ o: 100, h: 103, l: 99.5, c: 101.5, v: 45 });
    expect(bars[0].t).toBe(npt("2026-12-07", mins(11, 0)));
    expect(bars[1]).toMatchObject({ o: 101.5, c: 101.8, v: 7 });
  });

  test("one unknown-volume minute marks its bucket unknown", () => {
    const rows = [
      { ts: npt("2026-12-07", mins(11, 0)), open: 100, high: 100, low: 100, close: 100, volume: 10 },
      { ts: npt("2026-12-07", mins(11, 1)), open: 100, high: 100, low: 100, close: 100, volume: null },
    ];
    const bars = aggregateRealIntraday(rows, 15);
    const unknown = new Set(bars.map((b) => b.t));
    expect(nullifyUnknownVolume(bars, unknown)[0].v).toBeNull();
    expect(bars[0].v).toBe(10);
  });

  test("a duplicated minute timestamp never doubles the candle count", () => {
    const one = npt("2026-12-07", mins(11, 3));
    const rows = [
      { ts: one, open: 100, high: 100, low: 100, close: 100, volume: 4 },
      { ts: one, open: 100, high: 100, low: 100, close: 100, volume: 4 },
    ];
    const bars = aggregateRealIntraday(rows, 1);
    expect(bars).toHaveLength(1);
  });
});
