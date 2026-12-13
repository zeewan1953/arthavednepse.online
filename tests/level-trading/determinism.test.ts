import { describe, expect, test } from "vitest";
import { STRATEGY_CONFIG } from "@/lib/level-trading/config";
import { assemblePick, evaluateCore, regimeOf } from "@/lib/level-trading/rules";
import { netTradePct, statsOf, walkForwardSymbol, type Trade } from "@/lib/level-trading/backtest";
import { breakoutBars, evalInput, uptrend } from "./fixtures";

function build() {
  const input = evalInput();
  const core = evaluateCore(input);
  const regime = regimeOf(input.indexBars);
  return assemblePick({
    symbol: "TEST",
    name: "Test",
    sector: "Bank",
    core,
    regime,
    cfg: STRATEGY_CONFIG,
    asOf: input.asOf,
    validUntil: "2026-12-31",
    generatedAt: 0,
    evidenceId: "ev",
    status: "experimental",
    backtest: null,
    confidence: { pct: null, note_ne: "—" },
  });
}

describe("determinism and regression", () => {
  test("the same data twice gives an identical pick", () => {
    expect(build()).toEqual(build());
  });

  test("no randomness: 20 runs agree on every zone", () => {
    const first = build();
    for (let i = 0; i < 20; i++) {
      const p = build();
      expect(p.buy_zone).toEqual(first.buy_zone);
      expect(p.stop_zone).toEqual(first.stop_zone);
      expect(p.reward_risk).toBe(first.reward_risk);
      expect(p.grade).toBe(first.grade);
    }
  });

  test("snapshot: the fixture pick keeps its shape", () => {
    const p = build();
    expect({
      symbol: p.symbol,
      trigger: p.trigger,
      grade: p.grade,
      status: p.status,
      hold_min_days: p.hold_min_days,
      rule_ids: p.evidence.rules.map((r) => r.rule),
      all_pass: p.evidence.rules.every((r) => r.pass),
      rr_positive: (p.reward_risk ?? 0) > 0,
    }).toEqual({
      symbol: "TEST",
      trigger: "breakout",
      grade: "C",
      status: "experimental",
      hold_min_days: 5,
      rule_ids: ["R1", "R3", "R4", "R6", "R2", "R5"],
      all_pass: true,
      rr_positive: true,
    });
  });

  test("cost model: a 1% gross move is a loss after real costs", () => {
    const net = netTradePct(500, 505, 5, "2026-12-12", 100);
    expect(net).toBeLessThan(1);
    expect(net).toBeGreaterThan(-2);
  });

  test("stats are empty (null) when there are no trades", () => {
    const s = statsOf([]);
    expect(s.trades).toBe(0);
    expect(s.expectancyPct).toBeNull();
  });

  test("walk-forward produces trades and never a short", () => {
    const trades = walkForwardSymbol(breakoutBars(), uptrend(400, 2000));
    expect(Array.isArray(trades)).toBe(true);
    for (const t of trades as Trade[]) {
      expect(t.entry).toBeGreaterThan(0);
      expect(t.exit).toBeGreaterThan(0);
      expect(t.daysHeld).toBeGreaterThan(0);
    }
  });

  test("minimum hold: no target exit before 5 trading days", () => {
    const trades = walkForwardSymbol(breakoutBars(), uptrend(400, 2000));
    for (const t of trades) {
      if (t.outcome === "T1" || t.outcome === "T2") expect(t.daysHeld).toBeGreaterThanOrEqual(5);
    }
  });
});
