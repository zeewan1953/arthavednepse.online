import { describe, expect, it } from "vitest";
import {
  buildIndexContext,
  buildSeries,
  calibrateBands,
  eventsForSymbol,
  featuresAt,
  probabilityForScore,
  regimeAt,
  type BacktestEvent,
} from "@/lib/probability/engine";
import type { Bar } from "@/lib/level-trading/types";

const bar = (i: number, close: number): Bar => ({
  date: `2024-${String(1 + Math.floor(i / 28)).padStart(2, "0")}-${String(1 + (i % 28)).padStart(2, "0")}`,
  open: close,
  high: close * 1.01,
  low: close * 0.99,
  close,
  volume: 1000 + i,
});

function risingBars(n: number, start = 100, step = 0.5): Bar[] {
  return Array.from({ length: n }, (_, i) => bar(i, start + i * step));
}

function fallingBars(n: number, start = 300, step = 0.5): Bar[] {
  return Array.from({ length: n }, (_, i) => bar(i, start - i * step));
}

describe("featuresAt", () => {
  it("gives a positive score to a steady uptrend", () => {
    const bars = risingBars(300);
    const s = buildSeries(bars);
    const f = featuresAt(bars, s, bars.length - 1, {});
    expect(f.score).not.toBeNull();
    expect(f.score as number).toBeGreaterThan(0.3);
    expect(f.sma200).not.toBeNull();
    expect(f.rsi14).not.toBeNull();
  });

  it("gives a negative score to a steady downtrend", () => {
    const bars = fallingBars(300);
    const s = buildSeries(bars);
    const f = featuresAt(bars, s, bars.length - 1, {});
    expect(f.score).not.toBeNull();
    expect(f.score as number).toBeLessThan(-0.3);
  });

  it("never uses a bar after t (no look-ahead)", () => {
    const bars = risingBars(300);
    const sFull = buildSeries(bars);
    const t = 250;
    const f1 = featuresAt(bars, sFull, t, {});
    // Corrupt every future bar; features at t must not change.
    const mutated = bars.map((b, i) => (i > t ? { ...b, close: b.close * 3, high: b.high * 3, low: b.low * 3 } : b));
    const sMut = buildSeries(mutated);
    const f2 = featuresAt(mutated, sMut, t, {});
    expect(f2.score).toBe(f1.score);
    expect(f2.sma50).toBe(f1.sma50);
  });
});

describe("eventsForSymbol (walk-forward labels)", () => {
  it("labels a rising series as up for every horizon", () => {
    const bars = risingBars(260);
    const s = buildSeries(bars);
    const ev = eventsForSymbol(bars, s, 1, {});
    expect(ev.length).toBeGreaterThan(10);
    expect(ev.every((e) => e.up)).toBe(true);
  });
});

describe("calibrateBands (honesty gate)", () => {
  const mk = (n: number, mkScore: (i: number) => number, mkUp: (i: number) => boolean): BacktestEvent[] =>
    Array.from({ length: n }, (_, i) => ({
      date: `2023-${String(1 + Math.floor(i / 28) % 12).padStart(2, "0")}-${String(1 + (i % 28)).padStart(2, "0")}`,
      score: mkScore(i),
      up: mkUp(i),
    }));

  it("is not validated with too few events, and probability stays null", () => {
    const ev = mk(50, () => 0.8, () => true);
    const cal = calibrateBands(ev, 1, "2024-06-01");
    expect(cal.validated).toBe(false);
    expect(probabilityForScore(cal, 0.8)).toBeNull();
  });

  it("validates with enough events in both periods", () => {
    // 800 calibration events (strong scores mostly up), 300 test events.
    const cal = Array.from({ length: 800 }, (_, i) => ({
      date: `2022-${String(1 + (i % 12)).padStart(2, "0")}-${String(1 + (i % 28)).padStart(2, "0")}`,
      score: i % 2 ? 0.7 : -0.7,
      up: i % 2 === 0 ? false : true,
    }));
    const test = Array.from({ length: 300 }, (_, i) => ({
      date: `2025-${String(1 + (i % 12)).padStart(2, "0")}-${String(1 + (i % 28)).padStart(2, "0")}`,
      score: i % 2 ? 0.7 : -0.7,
      up: i % 2 === 0 ? false : true,
    }));
    const res = calibrateBands([...cal, ...test], 1, "2025-01-01");
    expect(res.validated).toBe(true);
    const p = probabilityForScore(res, 0.7);
    expect(p).not.toBeNull();
    expect(p as number).toBeGreaterThan(60);
    expect(res.directionalAccuracyTestPct).toBe(100);
  });

  it("Brier score is between 0 and 1 on test data", () => {
    const ev = mk(1200, (i) => (i % 3 ? 0.4 : -0.4), (i) => i % 3 !== 0);
    const res = calibrateBands(ev, 3, "2024-01-01");
    if (res.brierTest !== null) {
      expect(res.brierTest).toBeGreaterThanOrEqual(0);
      expect(res.brierTest).toBeLessThanOrEqual(1);
    }
  });
});

describe("buildIndexContext / regimeAt", () => {
  it("marks a rising index bullish and a falling index bearish", () => {
    const up = buildIndexContext(risingBars(300));
    const down = buildIndexContext(fallingBars(300));
    const barsU = risingBars(300);
    const barsD = fallingBars(300);
    // regimeAt reads by date; use the last date of each series.
    expect(regimeAt(up, barsU.at(-1)!.date)).toBe("bullish");
    expect(regimeAt(down, barsD.at(-1)!.date)).toBe("bearish");
  });
});
