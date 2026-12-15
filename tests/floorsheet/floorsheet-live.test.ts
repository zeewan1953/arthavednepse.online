import { describe, expect, test } from "vitest";
import { buildFloorsheetLiveDay } from "@/lib/floorsheet-live";

const raw = [
  { tradeOrder: 2, stockSymbol: "nabil", buyerMemberId: "58", sellerMemberId: "49", contractQuantity: 100, contractAmount: 52000 },
  { tradeOrder: 1, stockSymbol: "NIFRA", buyerMemberId: 42, sellerMemberId: "61", contractQuantity: 250, contractAmount: 58750 },
  { tradeOrder: 3, stockSymbol: "", buyerMemberId: "1", sellerMemberId: "2", contractQuantity: 10, contractAmount: 1000 },
  { tradeOrder: 4, stockSymbol: "HDL", buyerMemberId: "1", sellerMemberId: "2", contractQuantity: 0, contractAmount: 1000 },
  { tradeOrder: 5, stockSymbol: "HDL", buyerMemberId: "1", sellerMemberId: "2", contractQuantity: 10, contractAmount: -5 },
  { tradeOrder: 6, stockSymbol: "SCB", buyerMemberId: "", sellerMemberId: "2", contractQuantity: 10, contractAmount: 1000 },
];

describe("floorsheet live today builder", () => {
  test("keeps only valid stored contracts and sorts by contract no.", () => {
    const day = buildFloorsheetLiveDay("2026-12-15", raw);
    expect(day.date).toBe("2026-12-15");
    expect(day.scanned).toBe(6);
    expect(day.droppedInvalid).toBe(4);
    expect(day.totalContracts).toBe(2);
    expect(day.rows.map((r) => r.contractNo)).toEqual([1, 2]);
    expect(day.rows[0].symbol).toBe("NIFRA");
    expect(day.rows[1].symbol).toBe("NABIL");
    expect(day.rows[1].rate).toBeCloseTo(520);
    expect(day.rows[0].buyer).toBe("42");
  });

  test("totals are the sum of kept rows only", () => {
    const day = buildFloorsheetLiveDay("2026-12-15", raw);
    expect(day.totalQuantity).toBe(350);
    expect(day.totalAmount).toBe(110750);
  });

  test("empty input gives no fake rows", () => {
    const day = buildFloorsheetLiveDay("2026-12-15", []);
    expect(day.totalContracts).toBe(0);
    expect(day.rows).toEqual([]);
    expect(day.totalQuantity).toBe(0);
    expect(day.totalAmount).toBe(0);
  });
});
