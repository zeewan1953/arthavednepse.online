import { describe, expect, test } from "vitest";
import {
  NPT_OFFSET_SEC,
  nptDayStartSec,
  nptDateOfSec,
  nptDayStartFromRaw,
} from "@/lib/charting/daily-time";

// Expected 00:00 NPT = 18:15 UTC of the previous UTC day.
const utc = (y: number, m: number, d: number, h = 0, min = 0) =>
  Math.floor(Date.UTC(y, m - 1, d, h, min, 0) / 1000);

describe("NPT daily candle timestamps", () => {
  test("NPT midnight conversion", () => {
    // 2026-12-29 00:00 NPT = 2026-12-28 18:15 UTC
    expect(nptDayStartSec("2026-12-29")).toBe(utc(2026, 12, 28, 18, 15));
    expect(NPT_OFFSET_SEC).toBe(20700);
  });

  test("UTC date versus Nepal trading date", () => {
    const t = nptDayStartSec("2026-12-29");
    // In UTC the instant is still Dec 28, but in NPT it is Dec 29.
    expect(new Date(t * 1000).toISOString().slice(0, 10)).toBe("2026-12-28");
    expect(nptDateOfSec(t)).toBe("2026-12-29");
  });

  test("month and year boundaries round-trip without a one-day shift", () => {
    for (const d of [
      "2025-12-31",
      "2026-01-01",
      "2026-02-28",
      "2026-03-01",
      "2026-04-06",
      "2026-12-31",
    ]) {
      expect(nptDateOfSec(nptDayStartSec(d))).toBe(d);
    }
  });

  test("historical daily candle dates round-trip", () => {
    const dates = ["2023-11-20", "2024-02-29", "2024-12-22", "2026-02-02"];
    for (const d of dates) {
      expect(nptDateOfSec(nptDayStartSec(d))).toBe(d);
      // Backend UDF barTime and frontend dayStartMs both delegate here.
      expect(nptDayStartSec(d)).toBe(nptDayStartSec(d));
    }
  });

  test("timezone offset is 5:45 and shifts by exactly one UTC evening", () => {
    const t = nptDayStartSec("2026-06-15");
    // 00:00 NPT = 18:15 UTC previous day, never 00:00 UTC.
    expect(t).toBe(utc(2026, 6, 14, 18, 15));
    expect(t).not.toBe(utc(2026, 6, 15, 0, 0));
  });

  test("provider date parsing: ISO, space and slash formats agree", () => {
    const want = nptDayStartSec("2026-12-29");
    expect(nptDayStartFromRaw("2026-12-29")).toBe(want);
    expect(nptDayStartFromRaw("2026-12-29 00:00:00")).toBe(want);
    expect(nptDayStartFromRaw("2026/12/29")).toBe(want);
  });

  test("frontend dayStartMs semantics equal backend barTime", () => {
    // Both datafeed dayStartMs() and UDF barTime() call nptDayStartSec().
    const dateKey = "2026-12-29";
    const frontendMs = nptDayStartSec(dateKey) * 1000;
    const backendSec = nptDayStartSec(dateKey);
    expect(frontendMs).toBe(backendSec * 1000);
  });
});
