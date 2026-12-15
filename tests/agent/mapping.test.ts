import { describe, expect, it } from "vitest";

import { autoMap, normalizeDate, normalizeFieldName, normalizeNumber, toRecord } from "@/lib/agent/mapping";
import { REQUIRED_FIELDS } from "@/lib/agent/validate";

describe("normalizeNumber", () => {
  it("reads plain, grouped and marked numbers", () => {
    expect(normalizeNumber(510)).toBe(510);
    expect(normalizeNumber("1,000")).toBe(1000);
    expect(normalizeNumber("Rs. 12,500.50")).toBe(12500.5);
    expect(normalizeNumber("4.5%")).toBe(4.5);
  });

  it("returns null instead of guessing", () => {
    expect(normalizeNumber("")).toBeNull();
    expect(normalizeNumber("abc")).toBeNull();
    expect(normalizeNumber("12,50")).toBeNull();
    expect(normalizeNumber(null)).toBeNull();
    expect(normalizeNumber(Number.NaN)).toBeNull();
  });
});

describe("normalizeDate", () => {
  it("reads ISO, slash and named-month dates", () => {
    expect(normalizeDate("2026-12-11")).toBe("2026-12-11");
    expect(normalizeDate("2026/12/1")).toBe("2026-12-01");
    expect(normalizeDate("11 Dec 2026")).toBe("2026-12-11");
    expect(normalizeDate("11-Dec-2026")).toBe("2026-12-11");
  });

  it("refuses ambiguous or impossible dates", () => {
    expect(normalizeDate("12/11/2026")).toBeNull();
    expect(normalizeDate("2026-13-01")).toBeNull();
    expect(normalizeDate("hello")).toBeNull();
  });
});

describe("autoMap", () => {
  it("maps when every required field has an exact alias", () => {
    const fields = ["Symbol", "Date", "Open", "High", "Low", "Close", "Volume", "Turnover"];
    const result = autoMap("daily-bars", fields, REQUIRED_FIELDS["daily-bars"]);
    expect(result.confidence).toBe("high");
    expect(result.missing).toEqual([]);
    expect(result.mapping.close).toBe("Close");
  });

  it("is uncertain when a required field is absent", () => {
    const result = autoMap("daily-bars", ["Symbol", "Close"], REQUIRED_FIELDS["daily-bars"]);
    expect(result.confidence).not.toBe("high");
    expect(result.missing).toContain("tradeDate");
    const nothing = autoMap("daily-bars", ["a", "b"], REQUIRED_FIELDS["daily-bars"]);
    expect(nothing.confidence).toBe("low");
  });

  it("ignores separators and case only, never guesses near names", () => {
    expect(normalizeFieldName("Trade_Date")).toBe("tradedate");
    const result = autoMap("daily-bars", ["symbol", "trade_date", "open", "high", "low", "closing_price", "volume"], REQUIRED_FIELDS["daily-bars"]);
    expect(result.mapping.close).toBeUndefined();
    expect(result.missing).toContain("close");
  });
});

describe("toRecord", () => {
  it("builds a stable key and keeps missing values null", () => {
    const record = toRecord(
      "daily-bars",
      { symbol: "symbol", tradeDate: "date", close: "close", volume: "volume" },
      { symbol: "nabil", date: "2026-12-11", close: "510", volume: "1,000" },
      "https://example.com/api",
      0,
    );
    expect(record.key).toBe("nabil:2026-12-11");
    expect(record.values.volume).toBe(1000);
    expect(record.values.open).toBeUndefined();
    expect(record.sourceUrl).toBe("https://example.com/api");
  });

  it("falls back to a row key when the id fields are empty", () => {
    const record = toRecord("daily-bars", { symbol: "symbol" }, { symbol: "" }, "https://example.com", 7);
    expect(record.key).toBe("row-7");
  });
});
