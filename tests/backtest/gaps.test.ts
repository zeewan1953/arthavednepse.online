import { describe, it, expect } from "vitest";
import { walkExit } from "@/lib/backtest/exit";

function mkCandles() {
  return [
    { tradeDate: "2025-01-01", open: 100, high: 100, low: 100, close: 100, volume: 1 },
    { tradeDate: "2025-01-02", open: 90, high: 95, low: 88, close: 92, volume: 1 }, // gap through stop
    { tradeDate: "2025-01-03", open: 100, high: 100, low: 100, close: 100, volume: 1 },
  ];
}

describe("gap handling", () => {
  const plan = { target1: 110, target2: 120, target3: 130, breakEven: 100 };

  it("gap through stop fills at open", () => {
    const cs = mkCandles();
    const r = walkExit(cs, 0, plan, 95, 1);
    expect(r.exitReason).toBe("STOP_LOSS_HIT");
    expect(r.exitPrice).toBe(90);
  });

  it("stop only intraday", () => {
    const cs = [
      { tradeDate: "d0", open: 100, high: 100, low: 100, close: 100, volume: 1 },
      { tradeDate: "d1", open: 100, high: 100, low: 90, close: 95, volume: 1 },
    ];
    const r = walkExit(cs, 0, plan, 95, 1);
    expect(r.exitReason).toBe("STOP_LOSS_HIT");
    expect(r.exitPrice).toBe(95);
  });

  it("target hit", () => {
    const cs = [
      { tradeDate: "d0", open: 100, high: 100, low: 100, close: 100, volume: 1 },
      { tradeDate: "d1", open: 100, high: 135, low: 100, close: 130, volume: 1 },
    ];
    const r = walkExit(cs, 0, plan, 95, 1);
    expect(r.exitReason).toBe("TARGET_3_HIT");
    expect(r.exitPrice).toBe(130);
  });

  it("gap through target fills at open", () => {
    const cs = [
      { tradeDate: "d0", open: 100, high: 100, low: 100, close: 100, volume: 1 },
      { tradeDate: "d1", open: 135, high: 140, low: 130, close: 132, volume: 1 },
    ];
    const r = walkExit(cs, 0, plan, 95, 1);
    expect(r.exitReason).toBe("TARGET_3_HIT");
    expect(r.exitPrice).toBe(135);
  });

  it("both in one candle ambiguous", () => {
    const cs = [
      { tradeDate: "d0", open: 100, high: 100, low: 100, close: 100, volume: 1 },
      { tradeDate: "d1", open: 100, high: 135, low: 90, close: 100, volume: 1 },
    ];
    const r = walkExit(cs, 0, plan, 95, 1);
    expect(r.ambiguous).toBe(true);
  });
});
