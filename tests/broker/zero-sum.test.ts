import { describe, expect, test } from "vitest";
import { buildZeroSum } from "@/lib/zero-sum";

describe("buildZeroSum", () => {
  test("sums holding and release and proves buy == sell when complete", () => {
    const r = buildZeroSum("ADBL", [
      { brokerId: "44", buyQty: 46177, buyAmt: 46177 * 359.13, sellQty: 0, sellAmt: 0 },
      { brokerId: "42", buyQty: 25123, buyAmt: 25123 * 360.48, sellQty: 0, sellAmt: 0 },
      { brokerId: "81", buyQty: 0, buyAmt: 0, sellQty: 59300, sellAmt: 59300 * 359.35 },
      { brokerId: "49", buyQty: 0, buyAmt: 0, sellQty: 12000, sellAmt: 12000 * 359.39 },
    ]);
    // buy 71,300 vs sell 71,300 -> balanced
    expect(r.balanced).toBe(true);
    expect(r.totalBuyQty).toBe(71300);
    expect(r.totalSellQty).toBe(71300);
    expect(r.totalHolding).toBe(71300);
    expect(r.totalRelease).toBe(-71300);
    expect(r.holding[0].brokerId).toBe("44");
    expect(r.holding[0].avgRate).toBeCloseTo(359.13, 2);
    expect(r.release[0].qty).toBe(-59300);
    expect(r.release[0].avgRate).toBeCloseTo(359.35, 2);
    expect(r.droppedInvalid).toBe(0);
  });

  test("flags incomplete stored rows instead of inventing a balancing row", () => {
    const r = buildZeroSum("TEST", [
      { brokerId: "1", buyQty: 100, buyAmt: 10000, sellQty: 40, sellAmt: 4000 },
      { brokerId: "2", buyQty: 0, buyAmt: 0, sellQty: 10, sellAmt: 1000 },
    ]);
    expect(r.balanced).toBe(false);
    expect(r.diffQty).toBe(50);
    expect(r.totalHolding).toBe(100);
    expect(r.totalRelease).toBe(-50);
  });

  test("drops invalid rows and counts them", () => {
    const r = buildZeroSum("TEST", [
      { brokerId: "1", buyQty: 10, buyAmt: 1000, sellQty: 10, sellAmt: 1000 },
      { brokerId: "", buyQty: 5, buyAmt: 500, sellQty: 0, sellAmt: 0 },
      { brokerId: "3", buyQty: -5, buyAmt: 0, sellQty: 0, sellAmt: 0 },
      { brokerId: "4", buyQty: Number.NaN, buyAmt: 0, sellQty: 0, sellAmt: 0 },
    ]);
    expect(r.droppedInvalid).toBe(3);
    expect(r.totalBuyQty).toBe(10);
    expect(r.balanced).toBe(true);
  });

  test("broker that both bought and sold appears on both sides with net via totals", () => {
    const r = buildZeroSum("NMB", [
      { brokerId: "56", buyQty: 25010, buyAmt: 6962792, sellQty: 25305, sellAmt: 7045235 },
      { brokerId: "33", buyQty: 295, buyAmt: 90000, sellQty: 0, sellAmt: 0 },
    ]);
    expect(r.holding.map((h) => h.brokerId)).toContain("56");
    expect(r.release.map((x) => x.brokerId)).toContain("56");
    expect(r.totalBuyQty).toBe(r.totalSellQty);
  });
});
