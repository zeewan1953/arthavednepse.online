import { describe, expect, test } from "vitest";
import { DEFAULT_CONFIG } from "@/lib/scanner2/types";
import { sizePosition } from "@/lib/scanner2/risk";
import { ratchetStop } from "@/lib/scanner2/exit";
import { exitFillPrice } from "@/lib/scanner2/broker";

describe("scanner2 engine", () => {
  test("sizing basic", () => {
    const cfg = DEFAULT_CONFIG;
    const r = sizePosition({
      equity: 1000000, entry: 100, stop: 92, regime: "BULL", avgDailyVolume: 100000,
      config: cfg, sectorExposurePct: 0, openRiskPct: 0, concurrentPositions: 0,
    });
    expect(r.allowed).toBe(true);
    expect(r.quantity).toBeGreaterThan(0);
  });

  test("trailing stop never decreases", () => {
    const cfg = DEFAULT_CONFIG;
    let st = { stage: 0 as const, stop: 90, highestClose: 100, lowestLow5: 95 };
    const s1 = ratchetStop(st, 100, 0.5, 2, cfg);
    expect(s1.stop).toBeGreaterThanOrEqual(st.stop);
    const s2 = ratchetStop({ ...s1, highestClose: 120, lowestLow5: 110 }, 100, 2.5, 2, cfg);
    expect(s2.stop).toBeGreaterThanOrEqual(s1.stop);
    const s3 = ratchetStop({ ...s2, highestClose: 115, lowestLow5: 108 }, 100, 2.5, 2, cfg);
    expect(s3.stop).toBeGreaterThanOrEqual(s2.stop);
  });

  test("gap through stop exits at open", () => {
    const r = exitFillPrice(90, { o: 85, h: 88, l: 84, c: 86, v: 1000 }, DEFAULT_CONFIG);
    expect(r.reason).toBe("gap_through_stop");
    expect(r.price).toBe(85);
  });

  test("circuit locked exit blocked", () => {
    const r = exitFillPrice(90, { o: 89, h: 89, l: 88, c: 88, v: 0 }, DEFAULT_CONFIG);
    expect(r.blocked).toBe(true);
  });
});