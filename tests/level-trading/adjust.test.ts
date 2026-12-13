import { describe, expect, test } from "vitest";
import { adjustedBars, eventFactor, jumpPct, type CorporateAction } from "@/lib/level-trading/adjust";
import { addSessionsIn, isScheduledTradingDay, nextSessionIn, regimeFor } from "@/lib/level-trading/calendar";
import { CGT_SCHEDULE, capitalGainsTax, cgtRowFor } from "@/lib/level-trading/marketRules";
import type { Bar } from "@/lib/level-trading/types";

function series(closes: number[], start = "2021-12-20"): Bar[] {
  const out: Bar[] = [];
  const d = new Date(`${start}T00:00:00Z`);
  for (const c of closes) {
    out.push({ date: d.toISOString().slice(0, 10), open: c, high: c * 1.01, low: c * 0.99, close: c, volume: 1000 });
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

describe("price adjustment", () => {
  test("a 25% bonus divides earlier prices by 1.25", () => {
    const f = eventFactor({ symbol: "X", action: "dividend", bonus_pct: 25, cash_pct: 0, book_closure_date: "2022-01-01" }, 100);
    expect(f).toBeCloseTo(0.8, 6);
  });

  test("a normal cash dividend lowers the factor", () => {
    const f = eventFactor({ symbol: "X", action: "cash_dividend", bonus_pct: 0, cash_per_share: 5, book_closure_date: "2022-01-01" }, 100);
    expect(f).toBeCloseTo(0.95, 6);
  });

  test("an impossible cash dividend (percent vs rupees) is ignored", () => {
    // A Rs 400 "dividend" on a Rs 500 share is a source error, not a real cut.
    const f = eventFactor({ symbol: "X", action: "cash_dividend", bonus_pct: 0, cash_per_share: 400, book_closure_date: "2022-01-01" }, 500);
    expect(f).toBe(1);
  });

  test("the bonus jump disappears after adjustment and today's price stays", () => {
    const bars = series([100, 101, 102, 81.6, 82, 83]);
    const action: CorporateAction = { symbol: "X", action: "dividend", bonus_pct: 25, cash_pct: 0, book_closure_date: bars[3].date };
    expect(jumpPct(bars, bars[3].date)).toBeLessThan(-19); // raw: fake crash
    const { bars: adj, applied } = adjustedBars(bars, [action]);
    expect(applied).toBe(1);
    expect(jumpPct(adj, bars[3].date)!).toBeGreaterThan(-2);
    expect(adj[adj.length - 1].close).toBe(83); // newest price unchanged
  });

  test("no actions returns the same series", () => {
    const bars = series([10, 11, 12]);
    expect(adjustedBars(bars, []).bars).toEqual(bars);
  });

  test("a right issue is flagged, not adjusted", () => {
    const bars = series([100, 101, 90]);
    const { rightIssues, applied } = adjustedBars(bars, [
      { symbol: "X", action: "right", bonus_pct: null, cash_pct: null, book_closure_date: bars[2].date },
    ]);
    expect(rightIssues).toBe(1);
    expect(applied).toBe(0);
  });
});

describe("trading calendar", () => {
  test("the dated schedule is Mon–Fri from 6 Apr 2026", () => {
    expect(regimeFor("2026-04-05").weekdays).toEqual([0, 1, 2, 3, 4]);
    expect(regimeFor("2026-04-06").weekdays).toEqual([1, 2, 3, 4, 5]);
    expect(isScheduledTradingDay("2026-12-11")).toBe(true); // Friday
    expect(isScheduledTradingDay("2026-12-13")).toBe(false); // Sunday
  });

  test("holding counts use real sessions, not weekday arithmetic", () => {
    const days = ["2026-12-09", "2026-12-10", "2026-12-11", "2026-12-14"];
    expect(addSessionsIn(days, "2026-12-11", 1)).toBe("2026-12-14");
    expect(addSessionsIn(days, "2026-12-11", 5)).toBe("2026-12-14");
    expect(nextSessionIn(days, "2026-12-10")).toBe("2026-12-11");
  });
});

describe("dated CGT", () => {
  test("the table has dated rows", () => {
    expect(CGT_SCHEDULE.length).toBeGreaterThanOrEqual(2);
    expect(cgtRowFor("2026-01-01").shortPct).toBe(7.5);
    expect(cgtRowFor("2026-10-01").shortPct).toBe(5);
    expect(cgtRowFor("2026-10-01").longPct).toBe(3.75);
  });

  test("a trade is taxed at the rate of its sale date", () => {
    const old = capitalGainsTax({ gainRs: 10_000, holdingDays: 10, saleDate: "2026-01-05" });
    const now = capitalGainsTax({ gainRs: 10_000, holdingDays: 10, saleDate: "2026-11-05" });
    expect(old.taxRs).toBeCloseTo(750, 2);
    expect(now.taxRs).toBeCloseTo(500, 2);
  });

  test("institutions pay 10% in every period", () => {
    expect(capitalGainsTax({ gainRs: 10_000, holdingDays: 5, saleDate: "2026-01-05", institution: true }).taxRs).toBeCloseTo(1000, 2);
    expect(capitalGainsTax({ gainRs: 10_000, holdingDays: 5, saleDate: "2026-11-05", institution: true }).taxRs).toBeCloseTo(1000, 2);
  });
});
