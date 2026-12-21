import { describe, expect, test } from "vitest";
import {
  MARKET_RULES,
  addTradingDays,
  brokerCommission,
  calcTradeFees,
  capitalGainsTax,
  isLimitLock,
  isTradingDay,
  marketPhase,
  nextTradingDay,
  priceBand,
} from "@/lib/level-trading/marketRules";

describe("market rules", () => {
  test("daily limit is 15% and the band maths is exact", () => {
    expect(MARKET_RULES.dailyPriceLimitPct).toBe(15);
    const b = priceBand(500);
    expect(b.upper).toBe(575);
    expect(b.lower).toBe(425);
  });

  test("limit lock detects a 15% move, not a 10% one", () => {
    expect(isLimitLock(100, 110)).toBe(false);
    expect(isLimitLock(100, 115)).toBe(true);
    expect(isLimitLock(100, 85)).toBe(true);
  });

  test("broker commission follows the slab table and the Rs 10 floor", () => {
    expect(brokerCommission(40_000)).toBeCloseTo(144, 2); // 0.36%
    expect(brokerCommission(400_000)).toBeCloseTo(1320, 2); // 0.33%
    expect(brokerCommission(1_000_000)).toBeCloseTo(3100, 2); // 0.31%
    expect(brokerCommission(5_000_000)).toBeCloseTo(13500, 2); // 0.27%
    expect(brokerCommission(20_000_000)).toBeCloseTo(48000, 2); // 0.24%
    expect(brokerCommission(100)).toBe(10);
  });

  test("SEBON fee, DP fee and total for a real order", () => {
    const f = calcTradeFees(100, 500);
    expect(f.tradeValue).toBe(50_000);
    expect(f.brokerComm).toBeCloseTo(180, 2);
    expect(f.sebonFee).toBeCloseTo(7.5, 2);
    expect(f.dpFee).toBe(25);
    expect(f.total).toBeCloseTo(212.5, 2);
  });

  test("CGT: 5% short, 3.75% long, 10% institution, never on a loss", () => {
    expect(capitalGainsTax({ gainRs: 10_000, holdingDays: 10 }).taxRs).toBeCloseTo(500, 2);
    expect(capitalGainsTax({ gainRs: 10_000, holdingDays: 400 }).taxRs).toBeCloseTo(375, 2);
    expect(capitalGainsTax({ gainRs: 10_000, holdingDays: 10, institution: true }).taxRs).toBeCloseTo(1000, 2);
    expect(capitalGainsTax({ gainRs: -5_000, holdingDays: 10 }).taxRs).toBe(0);
  });

  test("trading days are Monday–Friday, not Sunday–Thursday", () => {
    expect(isTradingDay("2026-12-11")).toBe(true); // Friday
    expect(isTradingDay("2026-12-12")).toBe(false); // Saturday
    expect(isTradingDay("2026-12-13")).toBe(false); // Sunday
    expect(isTradingDay("2026-12-14")).toBe(true); // Monday
  });

  test("next trading day skips the weekend", () => {
    expect(nextTradingDay("2026-12-11")).toBe("2026-12-14");
    expect(addTradingDays("2026-12-11", 2)).toBe("2026-12-15");
  });

  test("market phase uses NPT session hours", () => {
    // 11:30 NPT = 05:45 UTC
    expect(marketPhase(new Date("2026-12-14T05:45:00Z"))).toBe("open");
    // 10:40 NPT = 05:00 UTC
    expect(marketPhase(new Date("2026-12-14T05:00:00Z"))).toBe("pre-open");
    // Saturday
    expect(marketPhase(new Date("2026-12-12T06:00:00Z"))).toBe("closed");
  });
});
