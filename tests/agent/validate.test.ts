import { describe, expect, it } from "vitest";

import type { ExtractedRecord } from "@/lib/agent/types";
import { batchHash, validateBatch, validateRecord } from "@/lib/agent/validate";

const NOW = new Date("2026-12-14T12:00:00+05:45").getTime();

function bar(patch: Record<string, number | string | null> = {}): ExtractedRecord {
  return {
    key: "NABIL:2026-12-11",
    dataset: "daily-bars",
    sourceUrl: "https://example.com/bars",
    values: {
      symbol: "NABIL",
      tradeDate: "2026-12-11",
      open: 500,
      high: 520,
      low: 495,
      close: 510,
      volume: 1000,
      ...patch,
    },
  };
}

describe("validateRecord", () => {
  it("accepts a clean daily bar", () => {
    expect(validateRecord(bar(), NOW)).toEqual([]);
  });

  it("rejects a missing field", () => {
    expect(validateRecord(bar({ close: null }), NOW)).toContain("missing_close");
  });

  it("rejects a non-positive close", () => {
    expect(validateRecord(bar({ close: 0 }), NOW)).toContain("close_not_positive");
  });

  it("rejects impossible OHLC values", () => {
    expect(validateRecord(bar({ high: 400 }), NOW)).toContain("high_lt_close");
    expect(validateRecord(bar({ low: 900 }), NOW)).toContain("low_gt_close");
  });

  it("rejects a future date and a bad date", () => {
    expect(validateRecord(bar({ tradeDate: "2026-12-20" }), NOW)).toContain("future_date");
    expect(validateRecord(bar({ tradeDate: "11/12/2026" }), NOW)).toContain("bad_trade_date");
  });

  it("rejects a negative volume", () => {
    expect(validateRecord(bar({ volume: -5 }), NOW)).toContain("bad_volume");
  });

  it("checks broker and floorsheet rules", () => {
    const broker: ExtractedRecord = {
      key: "58:2026-12-11",
      dataset: "broker-summary",
      sourceUrl: "https://example.com",
      values: { brokerCode: "58", tradeDate: "2026-12-11", purchaseAmt: 10, sellAmt: 4 },
    };
    expect(validateRecord(broker, NOW)).toEqual([]);
    expect(validateRecord({ ...broker, values: { ...broker.values, brokerCode: "AB" } }, NOW)).toContain("bad_broker_code");

    const trade: ExtractedRecord = {
      key: "1",
      dataset: "floorsheet",
      sourceUrl: "https://example.com",
      values: { tradeDate: "2026-12-11", stockSymbol: "NABIL", buyerMemberId: "1", sellerMemberId: "2", contractQuantity: 10, contractAmount: 5000 },
    };
    expect(validateRecord(trade, NOW)).toEqual([]);
    expect(validateRecord({ ...trade, values: { ...trade.values, contractQuantity: 0 } }, NOW)).toContain("bad_quantity");
  });
});

describe("validateBatch", () => {
  it("drops bad rows and counts them", () => {
    const out = validateBatch([bar(), bar({ close: 0 })], NOW);
    expect(out.accepted).toHaveLength(1);
    expect(out.rejected).toHaveLength(1);
    expect(out.rejected[0].issue).toContain("close_not_positive");
  });

  it("collapses duplicate keys and keeps the last value", () => {
    const out = validateBatch([bar({ close: 510 }), bar({ close: 515 })], NOW);
    expect(out.accepted).toHaveLength(1);
    expect(out.duplicates).toBe(1);
    expect(out.accepted[0].values.close).toBe(515);
  });

  it("leaves an empty batch empty", () => {
    const out = validateBatch([], NOW);
    expect(out.accepted).toEqual([]);
    expect(out.rejected).toEqual([]);
    expect(out.duplicates).toBe(0);
  });
});

describe("batchHash", () => {
  it("is stable for the same rows in any order", () => {
    const a = batchHash([bar()]);
    const b = batchHash([bar()]);
    expect(a).toBe(b);
  });

  it("changes when a value changes", () => {
    expect(batchHash([bar({ close: 510 })])).not.toBe(batchHash([bar({ close: 511 })]));
  });
});
