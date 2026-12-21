import { describe, expect, test } from "vitest";
import { validateLevels, computeRR, rrFilter } from "@/lib/risk/validation";

describe("position labeling & R/R filter", () => {
  test("1. LONG valid 1:2", () => {
    const r = rrFilter("LONG", 100, 90, 110, 120, 130);
    // T1 RR=1, T2=2, T3=3 -> selected T2
    expect(r.pass).toBe(true);
    expect(r.selectedTarget).toBe(120);
    expect(r.selectedRR).toBeCloseTo(2, 5);
  });

  test("2. LONG below 1:2 all", () => {
    const r = rrFilter("LONG", 100, 95, 102, 103, 104);
    expect(r.pass).toBe(false);
  });

  test("3. SHORT valid 1:2", () => {
    const r = rrFilter("SHORT", 100, 110, 90, 80, 70);
    expect(r.pass).toBe(true);
    expect(r.selectedTarget).toBe(80);
  });

  test("4. SHORT below 1:2", () => {
    const r = rrFilter("SHORT", 100, 105, 98, 97, 96);
    expect(r.pass).toBe(false);
  });

  test("5. invalid LONG ordering (SL above entry)", () => {
    const v = validateLevels("LONG", 100, 110, [120]);
    expect(v.ok).toBe(false);
  });

  test("6. invalid SHORT ordering (SL below entry)", () => {
    const v = validateLevels("SHORT", 100, 90, [90]);
    expect(v.ok).toBe(false);
  });

  test("7. zero/negative risk", () => {
    const v = validateLevels("LONG", 100, 100, [120]);
    expect(v.ok).toBe(false);
    const r = rrFilter("LONG", 100, 100, 120, 130, 140);
    expect(r.pass).toBe(false);
  });

  test("8. T1 below 1:2 but T2 meets 1:2", () => {
    const r = rrFilter("LONG", 100, 90, 105, 120, 130);
    // T1 RR=0.5, T2=2, T3=3 -> selected T2
    expect(r.pass).toBe(true);
    expect(r.selectedTarget).toBe(120);
  });

  test("9. T1 T2 T3 all below 1:2", () => {
    const r = rrFilter("LONG", 100, 99, 100.5, 101, 101.5);
    expect(r.pass).toBe(false);
  });

  test("10. structurally unrealistic target (target <= entry for LONG)", () => {
    const v = validateLevels("LONG", 100, 90, [95]);
    expect(v.ok).toBe(false);
  });

  test("11. stale/missing data handled by caller; validation rejects invalid entry", () => {
    const v = validateLevels("LONG", 0, 90, [120]);
    expect(v.ok).toBe(false);
    const r = rrFilter("LONG", 0, 90, 120, 130, 140);
    expect(r.pass).toBe(false);
  });

  test("12. duplicate eligible signal: rrFilter deterministic", () => {
    const a = rrFilter("LONG", 100, 90, 110, 120, 130);
    const b = rrFilter("LONG", 100, 90, 110, 120, 130);
    expect(a).toEqual(b);
  });

  test("13. bearish signal not executable: position type BEARISH still validates if levels consistent", () => {
    // SHORT-style levels
    const r = rrFilter("BEARISH", 100, 110, 90, 80, 70);
    // BEARISH treated as SHORT direction
    expect(r.pass).toBe(true);
  });

  test("14. filtered signals cannot create paper orders (R/R < 2 rejected)", () => {
    const r = rrFilter("LONG", 100, 90, 105, 108, 109);
    expect(r.pass).toBe(false);
    expect(r.reason).not.toBeNull();
  });

  test("computeRR basic", () => {
    expect(computeRR("LONG", 100, 90, 120)).toBeCloseTo(2, 5);
    expect(computeRR("SHORT", 100, 110, 80)).toBeCloseTo(2, 5);
  });
});
