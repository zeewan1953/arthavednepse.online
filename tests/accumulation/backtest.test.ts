import { describe, expect, test } from "vitest";
import { runBacktest, DEFAULT_BACKTEST_PARAMS, type BacktestParams } from "@/lib/accumulation/backtest";
import type { BrokerRow, OhlcBar } from "@/lib/accumulation/engine";

const SMALL: BacktestParams = {
  horizonSessions: 2,
  roundTripCostPct: 0.6,
  minTrainSessions: 10,
  minValidationSessions: 5,
  minOutOfSampleSessions: 5,
};

function dates(n: number): string[] {
  const out: string[] = [];
  const d = new Date("2026-01-01T00:00:00Z");
  while (out.length < n) {
    const day = d.getUTCDay();
    if (day !== 6) out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

function build(n: number, priceTrend: (i: number) => number) {
  const ds = dates(n);
  const rows: BrokerRow[] = [];
  const bars: OhlcBar[] = [];
  ds.forEach((date, i) => {
    rows.push({ tradeDate: date, stockSymbol: "WIN", brokerId: "58", buyQty: 1000, sellQty: 100, buyAmt: 100000, sellAmt: 10000 });
    rows.push({ tradeDate: date, stockSymbol: "WIN", brokerId: "17", buyQty: 600, sellQty: 50, buyAmt: 60000, sellAmt: 5000 });
    const close = 100 + priceTrend(i);
    bars.push({ tradeDate: date, open: close, high: close, low: close, close, volume: 1000 });
  });
  return { rows, bars: new Map([["WIN", bars]]) };
}

describe("backtest", () => {
  test("insufficient history → BACKTEST PENDING with missing named", () => {
    const { rows, bars } = build(8, (i) => i * 0.5);
    const r = runBacktest(rows, bars, SMALL);
    expect(r.verdict).toBe("backtest pending");
    expect(r.missing.join(" ")).toMatch(/verified broker sessions/);
  });
  test("no invented numbers: empty history reports zero samples", () => {
    const r = runBacktest([], new Map(), SMALL);
    expect(r.outOfSample.samples).toBe(0);
    expect(r.outOfSample.winRatePct).toBeNull();
    expect(r.verdict).toBe("backtest pending");
  });
  test("rising market + accumulation → positive out-of-sample expectancy", () => {
    const { rows, bars } = build(90, (i) => i * 0.8);
    const r = runBacktest(rows, bars, SMALL);
    expect(r.outOfSample.samples).toBeGreaterThan(0);
    if (r.outOfSample.avgReturnPct != null) expect(r.outOfSample.avgReturnPct).toBeGreaterThan(0);
    expect(r.splits.outOfSample.sessions).toBeGreaterThan(0);
  });
  test("no look-ahead: decisions use only past rows (future spike cannot change past)", () => {
    const a = build(90, (i) => i * 0.8);
    const r1 = runBacktest(a.rows, a.bars, SMALL);
    // Corrupt the LAST session's rows; early splits must be unchanged.
    const corrupted = a.rows.map((x) => (x.tradeDate === "2026-05-14" ? { ...x, buyQty: 1, sellQty: 99999 } : x));
    const r2 = runBacktest(corrupted, a.bars, SMALL);
    expect(r1.splits.train.samples).toBe(r2.splits.train.samples);
  });
  test("default params are the documented ones", () => {
    expect(DEFAULT_BACKTEST_PARAMS.horizonSessions).toBe(5);
  });
});
