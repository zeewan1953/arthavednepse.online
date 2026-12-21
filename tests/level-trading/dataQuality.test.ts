import { describe, expect, test } from "vitest";
import { assessDataQuality, cleanBars, expectedSessions } from "@/lib/level-trading/dataQuality";
import { uptrend } from "./fixtures";

describe("data quality gate", () => {
  test("enough clean bars passes", () => {
    const q = assessDataQuality(uptrend(300), 260);
    expect(q.ok).toBe(true);
    expect(q.status).toBe("ok");
    expect(q.completenessPct).toBeGreaterThan(90);
  });

  test("short history is insufficient_data, never guessed", () => {
    const q = assessDataQuality(uptrend(100), 260);
    expect(q.ok).toBe(false);
    expect(q.status).toBe("insufficient_data");
    expect(q.note).toContain("100");
  });

  test("a null close is dropped, never turned into zero", () => {
    const bars = uptrend(300);
    const dirty = bars.map((b, i) => (i === 10 ? { ...b, close: null as unknown as number } : b));
    const cleaned = cleanBars(dirty as never);
    expect(cleaned.length).toBe(299);
    expect(cleaned.every((b) => b.close > 0)).toBe(true);
    const q = assessDataQuality(cleaned, 260);
    expect(q.issues.some((i) => i.code === "missing_fields") || q.ok).toBe(true);
  });

  test("duplicate dates block the symbol", () => {
    const bars = uptrend(300);
    const dup = [...bars, bars[5]];
    const q = assessDataQuality(dup, 260);
    expect(q.ok).toBe(false);
    expect(q.issues.some((i) => i.code === "duplicate_dates")).toBe(true);
  });

  test("impossible OHLC is flagged", () => {
    const bars = uptrend(300);
    bars[100] = { ...bars[100], high: bars[100].low - 1 };
    const q = assessDataQuality(bars, 260);
    expect(q.issues.some((i) => i.code === "bad_ohlc")).toBe(true);
  });

  test("expected sessions count weekdays only", () => {
    // Mon 2026-12-07 .. Fri 2026-12-11 = 5 sessions
    expect(expectedSessions("2026-12-07", "2026-12-11")).toBe(5);
    // Mon .. next Mon = 6 sessions (weekend skipped)
    expect(expectedSessions("2026-12-07", "2026-12-14")).toBe(6);
  });
});
