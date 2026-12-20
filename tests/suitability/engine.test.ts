import { describe, it, expect } from "vitest";
import { assessSuitability, describeGoodTrade, type SuitabilityFeatures } from "@/lib/suitability/engine";

const good: SuitabilityFeatures = {
  regime: "BULLISH_TREND", trendUp: true, adx: 28,
  avgTurnover20: 6_000_000, volumeRatio: 2.2, atrPct: 0.03,
  smcScore: 84, fvgNear: true, atrCompression: true, volumeTaper: true,
  sectorBreadthPct: 70, brokerNet5: 12000,
};

describe("suitability engine", () => {
  it("grades a full setup as A and suitable", () => {
    const s = assessSuitability(good);
    expect(s.score).toBeGreaterThanOrEqual(80);
    expect(s.grade).toBe("A");
    expect(s.suitable).toBe(true);
    expect(s.reasons.length).toBeGreaterThan(0);
  });

  it("rejects a weak regime and low liquidity", () => {
    const s = assessSuitability({ ...good, regime: "SIDEWAYS", avgTurnover20: 200_000, adx: 12 });
    expect(s.suitable).toBe(false);
    expect(s.grade).not.toBe("A");
    expect(s.warnings.some((w) => /Regime/.test(w))).toBe(true);
    expect(s.warnings.some((w) => /liquidity/.test(w))).toBe(true);
  });

  it("flags missing broker data without inventing it", () => {
    const s = assessSuitability({ ...good, brokerNet5: null });
    expect(s.warnings.some((w) => /missing/.test(w))).toBe(true);
  });

  it("returns the good-trade checklist", () => {
    expect(describeGoodTrade().length).toBeGreaterThanOrEqual(8);
  });
});
