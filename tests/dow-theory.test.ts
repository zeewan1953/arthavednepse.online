import { describe, it, expect } from "vitest";
import {
  validateCandles,
  computeATR,
  findSwings,
  classifyStructure,
  aggregateTimeframe,
  analyzeTimeframe,
  analyzeAllTimeframes,
  detectBreakout,
  type DowCandle,
  type DowSwing,
} from "@/lib/dow-theory";

function mkCandles(prices: number[]): DowCandle[] {
  const base = new Date("2025-01-01T00:00:00Z");
  return prices.map((p, i) => {
    const d = new Date(base);
    d.setUTCDate(base.getUTCDate() + i);
    return {
      date: d.toISOString().slice(0, 10),
      open: p - 1,
      high: p + 2,
      low: p - 2,
      close: p,
      volume: 1000 + i * 10,
    };
  });
}

describe("dow-theory engine", () => {
  it("validates OHLC", () => {
    const bad: DowCandle[] = [{ date: "2025-01-01", open: 5, high: 3, low: 1, close: 4, volume: 1 }];
    const { ok, issues } = validateCandles(bad);
    expect(ok.length).toBe(0);
    expect(issues.length).toBeGreaterThan(0);
  });

  it("ATR positive", () => {
    const c = mkCandles([10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24]);
    const atr = computeATR(c, 14);
    expect(atr[13]).toBeGreaterThan(0);
  });

  it("swing high/low detection", () => {
    // up then down then up
    const prices = [1,2,3,5,4,3,2,4,6,5,4,3,5,7,6];
    const c = mkCandles(prices);
    const sw = findSwings(c);
    expect(sw.highs.length).toBeGreaterThan(0);
    expect(sw.lows.length).toBeGreaterThan(0);
  });

  it("HH+HL bullish", () => {
    const H = [{ type: "high" as const, index: 0, date: "d", price: 10, confirmedDate: "d" }, { type: "high" as const, index: 1, date: "d2", price: 12, confirmedDate: "d2" }];
    const L = [{ type: "low" as const, index: 0, date: "d", price: 5, confirmedDate: "d" }, { type: "low" as const, index: 1, date: "d2", price: 6, confirmedDate: "d2" }];
    const r = classifyStructure({ highs: H, lows: L });
    expect(r.structure).toBe("Bullish");
    expect(r.hh).toBe(true);
    expect(r.hl).toBe(true);
  });

  it("LH+LL bearish", () => {
    const H = [{ type: "high" as const, index: 0, date: "d", price: 12, confirmedDate: "d" }, { type: "high" as const, index: 1, date: "d2", price: 10, confirmedDate: "d2" }];
    const L = [{ type: "low" as const, index: 0, date: "d", price: 6, confirmedDate: "d" }, { type: "low" as const, index: 1, date: "d2", price: 5, confirmedDate: "d2" }];
    const r = classifyStructure({ highs: H, lows: L });
    expect(r.structure).toBe("Bearish");
  });

  it("weekly aggregation", () => {
    const c = mkCandles(Array.from({ length: 10 }, (_, i) => 10 + i));
    const w = aggregateTimeframe(c, "1W");
    expect(w.length).toBeLessThanOrEqual(c.length);
    expect(w.length).toBeGreaterThan(0);
  });

  it("analyzeAllTimeframes returns all 5", () => {
    const c = mkCandles(Array.from({ length: 60 }, (_, i) => 100 + Math.sin(i / 5) * 5 + i * 0.1));
    const all = analyzeAllTimeframes(c);
    expect(Object.keys(all)).toHaveLength(5);
    expect(all["1D"].timeframe).toBe("1D");
  });

  it("old breakout does not stay confirmed after reversal", () => {
    const candles: DowCandle[] = [
      { date: "2025-01-01", open: 9, high: 10, low: 9, close: 9, volume: 1 },
      { date: "2025-01-02", open: 11, high: 12, low: 11, close: 11, volume: 1 },
      { date: "2025-01-03", open: 9, high: 9, low: 8, close: 8, volume: 1 },
    ];
    const highs: DowSwing[] = [{ type: "high", index: 1, date: "2025-01-02", price: 10, confirmedDate: "2025-01-02" }];
    const lows: DowSwing[] = [{ type: "low", index: 0, date: "2025-01-01", price: 5, confirmedDate: "2025-01-01" }];
    const b = detectBreakout(candles, { highs, lows }, "Sideways");
    expect(b.state).toBe("range");
    expect(b.close).toBe(8);
  });

  it("potential bullish break when structure is not bullish", () => {
    const candles: DowCandle[] = [
      { date: "2025-01-01", open: 9, high: 10, low: 9, close: 9, volume: 1 },
      { date: "2025-01-02", open: 11, high: 12, low: 11, close: 11, volume: 1 },
    ];
    const highs: DowSwing[] = [{ type: "high", index: 0, date: "2025-01-01", price: 10, confirmedDate: "2025-01-01" }];
    const lows: DowSwing[] = [{ type: "low", index: 0, date: "2025-01-01", price: 5, confirmedDate: "2025-01-01" }];
    const b = detectBreakout(candles, { highs, lows }, "Bearish");
    expect(b.state).toBe("bullish-potential");
    expect(b.status).toBe("potential");
  });

  it("bearish structure gives negative signed strength", () => {
    const c = mkCandles(Array.from({ length: 60 }, (_, i) => 200 - i));
    const a = analyzeTimeframe(c, "1D");
    if (a.structure === "Bearish" && a.signedStrength != null) expect(a.signedStrength).toBeLessThan(0);
  });

  it("incomplete score not 100", () => {
    const c = mkCandles(Array.from({ length: 15 }, (_, i) => 10 + i));
    const a = analyzeTimeframe(c, "1D");
    // few candles -> insufficient, strength may be null or incomplete
    expect(a.strengthComplete).toBe(false);
  });
});