import { describe, it, expect } from "vitest";
import { simulateMtf, type HBar, type DBar, type MtfEntry, type MtfOptions } from "@/lib/signals/mtfEngine";

const OPTS: MtfOptions = {
  liquidityFloor: 1_000_000, rsiMax: 10, downMin: 3, volDry: 0.8,
  stopCapPct: 0.03, atrStopMult: 1.5, t1Pct: 0.03, trailAtrMult: 1.5,
  timeStopDays: 7, longDmaN: 100, obvLookback: 20, cmfMin: 0,
  useRsi: true, useDown: true, trail: true, slippagePct: 0, cgtRate: 0,
  riskPct: 1, initialCapital: 100_000,
};

function makeBars(n: number, price = 100, low = 99): { hbars: HBar[]; daily: DBar[]; idx: Map<string, number> } {
  const hbars: HBar[] = [];
  const daily: DBar[] = [];
  const idx = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    const d = `2024-01-${String(i + 1).padStart(2, "0")}`;
    hbars.push({ ts: 0, date: d, hour: 15, open: price, high: price, low, close: price, volume: 1000 });
    daily.push({ date: d, open: price, high: price, low, close: price, volume: 1000 });
    idx.set(d, i);
  }
  return { hbars, daily, idx };
}

function entry(price = 100, stop = 97, entryIdx = 2): MtfEntry {
  return { symbol: "T", date: "2024-01-03", entryIdx, entryPrice: price, stop, atr: 1, swingLow: stop };
}

describe("MTF exit firing (synthetic)", () => {
  it("fires STOP on intrabar low <= stop", () => {
    const { hbars, daily, idx } = makeBars(20);
    hbars[2].low = 96; hbars[2].high = 99;
    const t = simulateMtf("T", hbars, daily, idx, entry(), OPTS);
    expect(t).not.toBeNull();
    expect(t!.exitReason).toBe("STOP");
  });

  it("fires GAP_STOP when open <= stop", () => {
    const { hbars, daily, idx } = makeBars(20);
    hbars[2].open = 96; hbars[2].low = 95; hbars[2].high = 97;
    const t = simulateMtf("T", hbars, daily, idx, entry(), OPTS);
    expect(t).not.toBeNull();
    expect(t!.exitReason).toBe("GAP_STOP");
  });

  it("fires T1 partial then TIME exit", () => {
    const { hbars, daily, idx } = makeBars(20, 101, 101);
    for (let k = 3; k < hbars.length; k++) { hbars[k].open = 101; hbars[k].high = 101; hbars[k].low = 101; hbars[k].close = 101; }
    hbars[3].high = 103; hbars[3].low = 101; hbars[3].close = 102;
    const t = simulateMtf("T", hbars, daily, idx, entry(), OPTS);
    expect(t).not.toBeNull();
    expect(t!.t1Hit).toBe(true);
    expect(t!.exitReason).toBe("TIME");
  });

  it("fires trailing STOP after T1", () => {
    const { hbars, daily, idx } = makeBars(20, 100, 101);
    hbars[3].open = 101; hbars[3].high = 103; hbars[3].low = 101; hbars[3].close = 102;
    hbars[4].open = 102; hbars[4].low = 100; hbars[4].high = 101.5; hbars[4].close = 101;
    const t = simulateMtf("T", hbars, daily, idx, entry(), OPTS);
    expect(t).not.toBeNull();
    expect(t!.t1Hit).toBe(true);
    expect(t!.exitReason).toBe("STOP");
  });

  it("fires TIME stop after 7 days", () => {
    const { hbars, daily, idx } = makeBars(20);
    const t = simulateMtf("T", hbars, daily, idx, entry(), OPTS);
    expect(t).not.toBeNull();
    expect(t!.exitReason).toBe("TIME");
    expect(t!.holdDays).toBeGreaterThanOrEqual(6);
  });

  it("skips a locked lower-circuit bar (high==low, price at floor)", () => {
    const { hbars, daily, idx } = makeBars(20);
    // day 3 locked lower circuit at 85 (would be a stop hit otherwise)
    hbars[3].open = 85; hbars[3].high = 85; hbars[3].low = 85; hbars[3].close = 85;
    // keep stop above 85 so it would have triggered; locked bar should be skipped
    const t = simulateMtf("T", hbars, daily, idx, entry(100, 90), { ...OPTS, stopCapPct: 0.15 });
    expect(t).not.toBeNull();
    // should not exit on the locked bar as GAP_STOP at 85
    expect(t!.exitPrice).not.toBeCloseTo(85, 0);
  });
});
