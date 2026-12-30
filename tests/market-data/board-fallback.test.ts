import { describe, expect, it } from "vitest";
import { summaryFromBoard, barsFromBoard, sampleWindow, type FallbackRow } from "@/lib/market/board-fallback";

function row(over: Partial<FallbackRow> = {}): FallbackRow {
  return {
    symbol: "NABIL",
    ltp: 500,
    quantity: 100,
    open: 490,
    high: 510,
    low: 480,
    prevClose: 495,
    averagePrice: 500,
    pctChange: 1.01,
    ...over,
  };
}

describe("summaryFromBoard", () => {
  it("returns null when every row has no price", () => {
    expect(summaryFromBoard([row({ ltp: 0 })], "2026-12-28")).toBeNull();
    expect(summaryFromBoard([], "2026-12-28")).toBeNull();
  });

  it("builds the sync's board shape from real rows", () => {
    const s = summaryFromBoard([row(), row({ symbol: "ACLBSL", ltp: 700, prevClose: 690 })], "2026-12-28");
    expect(s).not.toBeNull();
    expect(s!.stock.detail.map((d) => d.s)).toEqual(["NABIL", "ACLBSL"]);
    expect(s!.stock.detail[0].lp).toBe(500);
    expect(s!.stock.detail[0].q).toBe(100);
    expect(s!.turnover.detail[1].op).toBe(490);
    expect(s!.broker.detail).toEqual([]);
    expect(s!.mt).toBe("fallback-nepse-direct");
  });
});

describe("barsFromBoard", () => {
  it("keeps a valid bar with volume and turnover", () => {
    const { bars, rejected } = barsFromBoard([row()], "2026-12-28");
    expect(rejected).toEqual([]);
    expect(bars).toHaveLength(1);
    expect(bars[0]).toMatchObject({ symbol: "NABIL", open: 490, high: 510, low: 480, close: 500, volume: 100 });
    expect(bars[0].turnover).toBe(50_000);
    expect(bars[0].source).toBe("nepse-direct:2026-12-28");
  });

  it("rejects a bar with no real open/high/low instead of inventing one", () => {
    const { bars, rejected } = barsFromBoard([row({ open: 0 })], "2026-12-28");
    expect(bars).toEqual([]);
    expect(rejected[0]).toEqual({ symbol: "NABIL", issue: "missing_ohlc" });
  });

  it("repairs a high below close from real values only", () => {
    const { bars } = barsFromBoard([row({ high: 495 })], "2026-12-28");
    expect(bars[0].high).toBe(500);
  });

  it("keeps zero volume when the board gives none", () => {
    const { bars } = barsFromBoard([row({ quantity: 0 })], "2026-12-28");
    expect(bars[0].volume).toBe(0);
  });
});

describe("sampleWindow", () => {
  it("returns everything for size 0 or larger than the list", () => {
    expect(sampleWindow([1, 2, 3], 0, 0)).toEqual([1, 2, 3]);
    expect(sampleWindow([1, 2, 3], 10, 0)).toEqual([1, 2, 3]);
  });

  it("rotates and wraps so every symbol is checked over a few ticks", () => {
    expect(sampleWindow([1, 2, 3, 4, 5], 2, 0)).toEqual([1, 2]);
    expect(sampleWindow([1, 2, 3, 4, 5], 2, 4)).toEqual([5, 1]);
    expect(sampleWindow([1, 2, 3, 4, 5], 2, 5)).toEqual([1, 2]);
  });
});
