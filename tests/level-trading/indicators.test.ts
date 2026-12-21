import { describe, expect, test } from "vitest";
import { atr, ema, isRising, median, obvSlope, returnPct, rsi, sma } from "@/lib/level-trading/indicators";

describe("indicators", () => {
  test("sma returns null until enough values exist", () => {
    expect(sma([1, 2, 3], 5)).toBeNull();
    expect(sma([1, 2, 3, 4, 5], 5)).toBe(3);
    expect(sma([1, 2, 3, 4, 5, 6], 5)).toBe(4);
  });

  test("ema of a constant series is that constant", () => {
    expect(ema(Array(30).fill(7), 20)).toBeCloseTo(7, 10);
  });

  test("ema follows a rising series above its SMA", () => {
    const v = Array.from({ length: 40 }, (_, i) => 100 + i);
    expect(ema(v, 10)! - sma(v, 10)!).toBeGreaterThanOrEqual(-1e-9);
  });

  test("atr needs one more bar than the period", () => {
    const flat = Array.from({ length: 15 }, () => ({ high: 101, low: 99, close: 100 }));
    expect(atr(flat, 14)).toBeCloseTo(2, 5);
    expect(atr(flat.slice(0, 14), 14)).toBeNull();
  });

  test("rsi is 100 for a strictly rising series and ~0 for falling", () => {
    const up = Array.from({ length: 30 }, (_, i) => 100 + i);
    const down = Array.from({ length: 30 }, (_, i) => 100 - i);
    expect(rsi(up, 14)).toBe(100);
    expect(rsi(down, 14)!).toBeLessThan(1);
    expect(rsi([1, 2, 3], 14)).toBeNull();
  });

  test("returnPct uses the close N sessions back", () => {
    expect(returnPct([100, 110, 121], 2)).toBeCloseTo(21, 5);
    expect(returnPct([100], 5)).toBeNull();
  });

  test("median handles odd and even counts", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([1, 2, 3, 4])).toBe(2.5);
    expect(median([])).toBeNull();
  });

  test("isRising is true only when the SMA is higher than before", () => {
    const rising = Array.from({ length: 260 }, (_, i) => 100 + i);
    expect(isRising(rising, 200, 20)).toBe(true);
    const flat = Array(260).fill(100);
    expect(isRising(flat, 200, 20)).toBe(false);
    expect(isRising([1, 2, 3], 200, 20)).toBeNull();
  });

  test("obvSlope is positive when up-day volume dominates", () => {
    const bars = Array.from({ length: 25 }, (_, i) => ({ high: 101, low: 99, close: 100 + i, volume: 1000 }));
    expect(obvSlope(bars, 20)!).toBeGreaterThan(0);
  });
});
