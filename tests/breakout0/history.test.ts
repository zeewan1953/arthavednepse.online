import { describe, expect, it } from "vitest";
import { historyInfo } from "@/lib/level-trading/history";
import { rulebookSpec } from "@/lib/level-trading/rulebook";
import { STRATEGY_CONFIG } from "@/lib/level-trading/config";
import type { Bar } from "@/lib/level-trading/types";

function bars(n: number): Bar[] {
  const out: Bar[] = [];
  for (let i = 0; i < n; i++) {
    const d = new Date(Date.UTC(2025, 0, 1 + i));
    out.push({ date: d.toISOString().slice(0, 10), open: 100, high: 101, low: 99, close: 100, volume: 1000 });
  }
  return out;
}

describe("historyInfo", () => {
  it("treats five sessions as under one month and below the minimum", () => {
    const h = historyInfo(bars(5), 21);
    expect(h.bars).toBe(5);
    expect(h.tier).toBe("under_1_month");
    expect(h.meets_minimum).toBe(false);
    expect(h.meets_year).toBe(false);
    expect(h.first_date).toBe("2025-01-01");
  });

  it("keeps a one-month stock analysable", () => {
    const h = historyInfo(bars(21), 21);
    expect(h.tier).toBe("1_month");
    expect(h.meets_minimum).toBe(true);
  });

  it("reports a full year as the preferred depth", () => {
    const h = historyInfo(bars(300), 21);
    expect(h.tier).toBe("1_year_plus");
    expect(h.meets_year).toBe(true);
  });
});

describe("rulebook audit", () => {
  const spec = rulebookSpec();

  it("uses the live config for its numbers", () => {
    expect(spec.strategy_version).toBe(STRATEGY_CONFIG.version);
    expect(spec.minimum_history_bars).toBe(STRATEGY_CONFIG.universe.minHistoryDays);
    expect(spec.minimum_history_bars).toBe(21);
    expect(spec.preferred_history_bars).toBe(STRATEGY_CONFIG.universe.preferredHistoryDays);
  });

  it("lists R1-R8 and marks R7 as not implemented", () => {
    expect(spec.rules.map((r) => r.id)).toEqual(["R1", "R2", "R3", "R4", "R5", "R6", "R7", "R8"]);
    expect(spec.rules.find((r) => r.id === "R7")?.implemented).toBe(false);
    expect(spec.rules.filter((r) => r.implemented)).toHaveLength(7);
  });
});
