import { describe, expect, it } from "vitest";
import { isValidIndexBar } from "@/lib/charting/index-bar-validation";

describe("NEPSE index daily candle validation", () => {
  it("rejects index rows without a real open", () => {
    expect(isValidIndexBar({
      date: "2026-12-31",
      o: 0,
      h: 2579.28,
      l: 2553.12,
      c: 2556.31,
      v: 0,
    })).toBe(false);
  });

  it("rejects a flat zero-volume row but keeps a flat traded session", () => {
    const flat = { date: "2026-12-31", o: 2500, h: 2500, l: 2500, c: 2500 };
    expect(isValidIndexBar({ ...flat, v: 0 })).toBe(false);
    expect(isValidIndexBar({ ...flat, v: 1_000_000 })).toBe(true);
  });

  it("rejects impossible OHLC while accepting a complete real candle", () => {
    expect(isValidIndexBar({
      date: "2026-12-31",
      o: 2500,
      h: 2490,
      l: 2480,
      c: 2485,
      v: 100,
    })).toBe(false);
    expect(isValidIndexBar({
      date: "2026-12-31",
      o: 2500,
      h: 2520,
      l: 2480,
      c: 2510,
      v: 100,
    })).toBe(true);
  });
});
