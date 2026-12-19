import { describe, it, expect } from "vitest";
import { computeMaxDrawdown } from "@/lib/backtest/drawdown";

describe("computeMaxDrawdown", () => {
  it("monotonic rising curve DD=0", () => {
    const r = computeMaxDrawdown([100, 110, 120, 130]);
    expect(r.maxDrawdownPct).toBe(0);
    expect(r.maxDrawdownCurrency).toBe(0);
  });
  it("single drop", () => {
    const r = computeMaxDrawdown([100, 90]);
    expect(r.maxDrawdownCurrency).toBe(10);
    expect(r.maxDrawdownPct).toBe(10);
  });
  it("multiple peaks", () => {
    const r = computeMaxDrawdown([100, 120, 110, 130, 125]);
    expect(r.maxDrawdownCurrency).toBe(10);
  });
  it("recovery then deeper drop", () => {
    const r = computeMaxDrawdown([100, 120, 115, 130, 100]);
    expect(r.maxDrawdownCurrency).toBe(30);
  });
  it("equity reaching zero", () => {
    const r = computeMaxDrawdown([100, 50, 0]);
    expect(r.maxDrawdownPct).toBe(100);
  });
  it("equity going negative caps at 100 and flags", () => {
    const r = computeMaxDrawdown([100, -10]);
    expect(r.maxDrawdownPct).toBe(100);
    expect(r.flagged).toBe(true);
  });
  it("empty curve", () => {
    const r = computeMaxDrawdown([]);
    expect(r.maxDrawdownPct).toBe(0);
  });
  it("single point", () => {
    const r = computeMaxDrawdown([100]);
    expect(r.maxDrawdownPct).toBe(0);
  });
});
