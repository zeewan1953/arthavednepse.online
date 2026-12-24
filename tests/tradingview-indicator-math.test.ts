import { describe, expect, it } from "vitest";
import { emaStep, volumeWeightedMedian, vwmoSeries, zeroLagMacd, zlemaSeries } from "@/lib/tradingview/indicatorMath";
import { zlema as dashboardZlema } from "@/lib/charting/indicators-extra2";
import { findSwingLevels } from "@/lib/tradingview/supportResistance";

describe("indicator math", () => {
  it("seeds an EMA with the first value and applies the standard alpha", () => {
    expect(emaStep(NaN, 10, 3)).toBe(10);
    expect(emaStep(10, 20, 3)).toBe(15);
  });

  it("produces MACD, signal and histogram with the histogram identity", () => {
    const values = Array.from({ length: 60 }, (_, i) => 100 + i + (i % 5));
    const points = zeroLagMacd(values, 12, 26, 9);
    expect(points).toHaveLength(values.length);
    for (const point of points) {
      expect(point.hist).toBeCloseTo(point.macd - point.signal, 10);
      expect(Number.isFinite(point.macd)).toBe(true);
    }
    expect(points[59].macd).not.toBe(points[58].macd);
  });

  it("matches the dashboard Zero Lag EMA formula", () => {
    const values = Array.from({ length: 80 }, (_, i) => 100 + Math.sin(i / 4) * 12 + i * 0.3);
    const bars = values.map((v, i) => ({ t: i, o: v, h: v, l: v, c: v, v: 100 }));
    const theirs = dashboardZlema(bars, 21).map((p) => p.value);
    const ours = zlemaSeries(values, 21)
      .slice(values.length - theirs.length)
      .map((v) => Math.round(v * 100) / 100);
    expect(ours).toEqual(theirs);
  });

  it("uses volume weighting for the median price", () => {
    expect(volumeWeightedMedian([10, 20, 30], [1, 1, 8])).toBe(30);
    expect(volumeWeightedMedian([10, 20], [3, 1])).toBe(10);
    expect(volumeWeightedMedian([10, 20, 30], [0, 0, 0])).toBe(20);
  });

  it("computes VWMO with warm-up, smoothing and signal", () => {
    const bars = Array.from({ length: 30 }, (_, i) => ({
      price: 100 + i,
      volume: i % 3 === 0 ? 10 : 1,
    }));
    const out = vwmoSeries(bars, 20, 3, 9);
    expect(out.slice(0, 19).every((p) => p.osc === null)).toBe(true);
    expect(out[19].osc).not.toBeNull();
    expect(Number.isFinite(out[29].signal as number)).toBe(true);
  });

  it("finds swing levels on the current timeframe only and ignores the last bar as a pivot", () => {
    const bars = [
      { high: 10, low: 9, close: 9.5 },
      { high: 12, low: 11, close: 11.5 },
      { high: 20, low: 12, close: 13 },
      { high: 12, low: 8, close: 9 },
      { high: 11, low: 5, close: 6 },
      { high: 13, low: 9, close: 12 },
      { high: 14, low: 10, close: 11 },
    ];
    const levels = findSwingLevels(bars, 20, 1);
    expect(levels.resistances).toContain(20);
    expect(levels.supports).toContain(5);
    expect(levels.resistances.every((v) => v > 11)).toBe(true);
    expect(levels.supports.every((v) => v < 11)).toBe(true);
  });
});
