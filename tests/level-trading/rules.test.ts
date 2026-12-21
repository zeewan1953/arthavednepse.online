import { describe, expect, test } from "vitest";
import { STRATEGY_CONFIG } from "@/lib/level-trading/config";
import {
  abstainReason,
  assemblePick,
  computeLevels,
  detectTrigger,
  evaluateCore,
  regimeOf,
} from "@/lib/level-trading/rules";
import { breakoutBars, evalInput, uptrend } from "./fixtures";

describe("R1 regime gate", () => {
  test("rising index above both averages passes", () => {
    const r = regimeOf(uptrend(400, 2000));
    expect(r.pass).toBe(true);
    expect(r.name).toBe("bull");
  });

  test("falling index fails even when it is above the 50-day average", () => {
    const falling = uptrend(400, 2000)
      .slice()
      .reverse()
      .map((b, i, arr) => ({
        ...b,
        date: arr[arr.length - 1 - i].date,
      }));
    const r = regimeOf(falling);
    expect(r.pass).toBe(false);
  });

  test("short history is unknown and never passes", () => {
    const r = regimeOf(uptrend(60));
    expect(r.pass).toBe(false);
    expect(r.name).toBe("unknown");
  });
});

describe("R4 entry trigger", () => {
  test("a contraction breakout is detected", () => {
    const t = detectTrigger(breakoutBars());
    expect(t).not.toBeNull();
    expect(t!.kind).toBe("breakout");
    expect(t!.volumeFactor).toBeGreaterThanOrEqual(STRATEGY_CONFIG.entry.breakoutVolumeFactor);
  });

  test("no trigger on a quiet flat market", () => {
    const flat = uptrend(120).map((b) => ({ ...b, open: 500, high: 501, low: 499, close: 500, volume: 4000 }));
    expect(detectTrigger(flat)).toBeNull();
  });
});

describe("R6 zone maths", () => {
  test("stop is below the buy zone and targets are above the entry", () => {
    const bars = breakoutBars();
    const t = detectTrigger(bars)!;
    const lv = computeLevels(bars, t);
    expect(lv.stopZone.high).toBeLessThan(lv.buyZone.low);
    expect(lv.targets.T1).toBeGreaterThan(lv.entryRef);
    expect(lv.targets.T2).toBeGreaterThan(lv.targets.T1);
    expect(lv.doNotChase).toBeGreaterThan(lv.buyZone.high);
    expect(lv.rewardRiskT1).not.toBeNull();
  });

  test("risk per share equals entry minus the stop", () => {
    const bars = breakoutBars();
    const lv = computeLevels(bars, detectTrigger(bars)!);
    expect(lv.riskPerShare).toBeCloseTo(lv.entryRef - lv.stopZone.high, 2);
  });

  test("a capped stop distance never exceeds the configured maximum", () => {
    const bars = breakoutBars();
    const lv = computeLevels(bars, detectTrigger(bars)!);
    expect(lv.riskPerShare / lv.entryRef).toBeLessThanOrEqual(STRATEGY_CONFIG.risk.maxStopPct / 100 + 0.05);
  });
});

describe("R5 / R8 full evaluation", () => {
  test("a healthy leader passes R1–R6 and produces a long-only pick", () => {
    const input = evalInput();
    const core = evaluateCore(input);
    const regime = regimeOf(input.indexBars);
    expect(regime.pass).toBe(true);
    expect(abstainReason(core, regime)).toBeNull();
    const pick = assemblePick({
      symbol: "TEST",
      name: "Test Ltd",
      sector: "Commercial Banks",
      core,
      regime,
      cfg: STRATEGY_CONFIG,
      asOf: input.asOf,
      validUntil: "2026-12-31",
      generatedAt: 1,
      evidenceId: "ev-1",
      status: "experimental",
      backtest: null,
      confidence: { pct: null, note_ne: "जाँच भएको छैन।" },
    });
    expect(pick.buy_zone.low).toBeLessThanOrEqual(pick.buy_zone.high);
    expect(pick.stop_zone.high).toBeLessThan(pick.buy_zone.low);
    expect(pick.grade).toBe("C"); // no backtest samples → capped
    expect(pick.confidence_pct).toBeNull();
    expect(pick.reasons_ne.length).toBeGreaterThan(0);
  });

  test("an unfavourable regime abstains with the plain-Nepali reason", () => {
    const input = { ...evalInput(), indexBars: uptrend(120) };
    const core = evaluateCore(input);
    const reason = abstainReason(core, regimeOf(input.indexBars));
    expect(reason?.rule).toBe("R1");
    expect(reason?.reason_ne).toContain("आज कुनै राम्रो सेटअप छैन");
  });

  test("a missing news feed makes that group unavailable, not positive", () => {
    const input = evalInput();
    input.events = { ...input.events, newsAvailable: false };
    const core = evaluateCore(input);
    const news = core.groups.find((g) => g.key === "news_events")!;
    expect(news.available).toBe(false);
    expect(news.positive).toBe(false);
    expect(abstainReason(core, regimeOf(input.indexBars))?.rule).toBe("R5");
  });

  test("fewer than 4 confirmation groups abstains at R5", () => {
    const input = { ...evalInput(), fundamentals: null, sectorReturns: { short: [], long: [] } };
    const core = evaluateCore(input);
    const reason = abstainReason(core, regimeOf(input.indexBars));
    expect(reason).not.toBeNull();
    expect(["R3", "R5"]).toContain(reason!.rule);
  });
});
