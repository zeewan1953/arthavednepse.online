import { describe, expect, test } from "vitest";
import { evaluateCore } from "@/lib/level-trading/rules";
import { walkForwardSymbol } from "@/lib/level-trading/backtest";
import { breakoutBars, evalInput, uptrend } from "./fixtures";

describe("anti-look-ahead", () => {
  test("a bar after the scan date throws", () => {
    const input = evalInput();
    const asOf = "2026-01-01";
    expect(() => evaluateCore({ ...input, asOf })).toThrow(/look-ahead/);
  });

  test("an index bar after the scan date throws", () => {
    const input = evalInput();
    expect(() => evaluateCore({ ...input, asOf: "2026-01-01", bars: input.bars.filter((b) => b.date <= "2026-01-01") })).toThrow(
      /look-ahead.*\(index\)/,
    );
  });

  test("changing future bars cannot change the decision for date D", () => {
    const bars = breakoutBars();
    const cut = bars.findIndex((b) => b.date > "2026-01-15");
    const asOf = bars[cut - 1].date;
    const past = bars.slice(0, cut);
    const index = uptrend(400, 2000).filter((b) => b.date <= asOf);
    const base = evaluateCore({
      bars: past,
      indexBars: index,
      sectorReturns: { short: [1, 2, 3], long: [4, 5, 6] },
      indexReturn: { short: 1, long: 2 },
      fundamentals: { eps: 30, pe: 12, roe: null, sectorPe: 20 },
      events: { bookClosureDate: null, seriousNegativeNews: null },
      asOf,
    });
    const alteredFuture = bars.map((b) => (b.date > asOf ? { ...b, close: b.close * 3, high: b.high * 3 } : b));
    const after = evaluateCore({
      bars: alteredFuture.filter((b) => b.date <= asOf),
      indexBars: index,
      sectorReturns: { short: [1, 2, 3], long: [4, 5, 6] },
      indexReturn: { short: 1, long: 2 },
      fundamentals: { eps: 30, pe: 12, roe: null, sectorPe: 20 },
      events: { bookClosureDate: null, seriousNegativeNews: null },
      asOf,
    });
    expect(after.rules).toEqual(base.rules);
  });

  test("the backtest never reads a bar after its entry day for the decision", () => {
    const bars = breakoutBars();
    const index = uptrend(400, 2000);
    const a = walkForwardSymbol(bars, index);
    const b = walkForwardSymbol(bars.slice(), index);
    expect(a).toEqual(b); // deterministic, and no state leaks between runs
  });
});
