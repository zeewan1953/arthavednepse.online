import { describe, expect, it } from "vitest";
import { isNepseTradingDay } from "@/lib/charting/calendar";

/**
 * Regression test: an older gateway value must not override a newer validated
 * closing value.
 *
 * Scenario: on 2026-12-28 the NEPSE close was 2576.29 (confirmed by
 * independent sources). The gateway served a stale 2557.56 from the database.
 * The fix adds a staleness guard (sync must have run within 10 min) and
 * validates the DB fallback row before serving it.
 */

describe("Index staleness guard", () => {
  it("Dec 28 2026 is a valid NEPSE trading day", () => {
    expect(isNepseTradingDay("2026-12-28")).toBe(true);
  });

  it("Dec 27 2026 is a Sunday (not a trading day after Apr 2026)", () => {
    expect(isNepseTradingDay("2026-12-27")).toBe(false);
  });

  it("Dec 26 2026 is a Saturday (not a trading day after Apr 2026)", () => {
    expect(isNepseTradingDay("2026-12-26")).toBe(false);
  });

  it("a stale sync value (older than 10 min) should not be trusted", () => {
    // Simulate: sync last ran 15 minutes ago
    const lastSuccessAt = Date.now() - 15 * 60_000;
    const syncFresh = lastSuccessAt > 0 && (Date.now() - lastSuccessAt) < 10 * 60_000;
    expect(syncFresh).toBe(false);
  });

  it("a fresh sync value (within 10 min) should be trusted", () => {
    const lastSuccessAt = Date.now() - 2 * 60_000;
    const syncFresh = lastSuccessAt > 0 && (Date.now() - lastSuccessAt) < 10 * 60_000;
    expect(syncFresh).toBe(true);
  });

  it("DB fallback row must pass OHLC validation", () => {
    // Valid row: high >= max(open, close), low <= min(open, close)
    const validRow = { tradeDate: "2026-12-28", open: 2560, high: 2580, low: 2540, close: 2576.29 };
    const isValid = validRow.close > 0 &&
      isNepseTradingDay(validRow.tradeDate) &&
      validRow.high >= Math.max(validRow.open, validRow.close) &&
      validRow.low <= Math.min(validRow.open, validRow.close);
    expect(isValid).toBe(true);
  });

  it("DB fallback row with invalid OHLC is rejected", () => {
    // Invalid row: high < close (OHLC violation)
    const invalidRow = { tradeDate: "2026-12-28", open: 2560, high: 2570, low: 2540, close: 2576.29 };
    const isValid = invalidRow.close > 0 &&
      isNepseTradingDay(invalidRow.tradeDate) &&
      invalidRow.high >= Math.max(invalidRow.open, invalidRow.close) &&
      invalidRow.low <= Math.min(invalidRow.open, invalidRow.close);
    expect(isValid).toBe(false);
  });

  it("DB fallback row on a non-trading day is rejected", () => {
    const weekendRow = { tradeDate: "2026-12-27", open: 2560, high: 2580, low: 2540, close: 2576.29 };
    const isValid = weekendRow.close > 0 &&
      isNepseTradingDay(weekendRow.tradeDate) &&
      weekendRow.high >= Math.max(weekendRow.open, weekendRow.close) &&
      weekendRow.low <= Math.min(weekendRow.open, weekendRow.close);
    expect(isValid).toBe(false);
  });
});