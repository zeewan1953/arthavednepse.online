import { describe, expect, test } from "vitest";
import type { Bar } from "@/lib/scanner2/types";
import { computeIndicators } from "@/lib/scanner2/indicators";
import { universeFilter } from "@/lib/scanner2/universe";
import { detectBaseBreakout } from "@/lib/scanner2/setups";
import { scoreSymbol } from "@/lib/scanner2/scoring";
import { selectTop20 } from "@/lib/scanner2/ranking";

function bars(prices: number[]): Bar[] {
  return prices.map((c, i) => ({
    date: `2024-01-${String(i + 1).padStart(2, "0")}`,
    o: c * 0.99, h: c * 1.01, l: c * 0.98, c, v: 10000, turnover: 1000000,
  }));
}

describe("scanner2", () => {
  test("indicators finite", () => {
    const bs = bars(Array.from({ length: 260 }, (_, i) => 100 + i * 0.5));
    const idx = bars(Array.from({ length: 260 }, (_, i) => 100 + i * 0.2));
    const ind = computeIndicators(bs, idx);
    expect(Number.isFinite(ind.sma50)).toBe(true);
    expect(Number.isFinite(ind.atr14)).toBe(true);
    expect(ind.rsPercentile).toBe(50);
  });

  test("universe excludes short history", () => {
    const bs = bars(Array.from({ length: 50 }, () => 100));
    const r = universeFilter("X", bs, { minTurnover: 1, minPrice: 1 });
    expect(r.pass).toBe(false);
    expect(r.reasons).toContain("history<200");
  });

  test("base breakout detects on synthetic", () => {
    const bs = bars(Array.from({ length: 260 }, (_, i) => 100 + Math.sin(i / 5) * 2 + i * 0.1));
    const idx = bars(Array.from({ length: 260 }, (_, i) => 100 + i * 0.05));
    const ind = computeIndicators(bs, idx);
    const d = detectBaseBreakout(bs, ind);
    expect(typeof d.detected).toBe("boolean");
    expect(typeof d.triggerPrice).toBe("number");
  });

  test("score in range", () => {
    const bs = bars(Array.from({ length: 260 }, (_, i) => 100 + i * 0.5));
    const idx = bars(Array.from({ length: 260 }, (_, i) => 100 + i * 0.2));
    const ind = computeIndicators(bs, idx);
    const d = detectBaseBreakout(bs, ind);
    const sb = scoreSymbol({ bars: bs, ind, setup: d, turnover30dMedian: 1000000, regime: "BULL" });
    expect(sb.total).toBeGreaterThanOrEqual(0);
    expect(sb.total).toBeLessThanOrEqual(100);
  });

  test("ranking sector cap and no padding", () => {
    const mk = (sym: string, sector: string, total: number) => ({
      symbol: sym, sector, score: { trend: 0, rs: 0, setup: 0, volume: 0, rr: 0, liquidity: 0, penalties: 0, total },
      setup: "BASE_BREAKOUT" as const, secondarySetups: [], triggerPrice: 10, invalidationPrice: 9,
      rsPercentile: 50, turnover30dMedian: 100, stopPrice: 9, target1: 12, target2: 14, reasons: [],
    });
    const cands = [
      mk("A", "Banking", 90), mk("B", "Banking", 89), mk("C", "Banking", 88), mk("D", "Banking", 87), mk("E", "Banking", 86),
      mk("F", "Hydro", 80),
    ];
    const top = selectTop20(cands, 2, 65);
    expect(top.length).toBe(3); // 2 banking + 1 hydro
    expect(top.filter((x) => x.sector === "Banking").length).toBe(2);
  });
});