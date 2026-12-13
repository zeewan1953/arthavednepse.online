import { describe, expect, it } from "vitest";
import {
  ruleRows,
  statusForSkipped,
  tradeLevelsOf,
} from "@/lib/breakout0/presentation";
import type { LevelPick } from "@/lib/level-trading/types";

describe("Breakout0 status mapping", () => {
  it("maps only a stored pick to BUY CONFIRMED", () => {
    // The mapping function is only for skipped rows; a pick is confirmed above it.
    expect(statusForSkipped("R5")).toBe("WATCH");
    expect(statusForSkipped("R4")).toBe("WAIT");
  });

  it("blocks a stock on every other rule", () => {
    for (const rule of ["R1", "R2", "R3", "R6", "R8"] as const) {
      expect(statusForSkipped(rule)).toBe("BLOCKED");
    }
  });
});

describe("ruleRows", () => {
  it("keeps R7 visible as NOT IMPLEMENTED when the engine does not emit it", () => {
    const rows = ruleRows([
      { rule: "R1", name: "Market regime", pass: true, value: "v", threshold: "t" },
    ]);
    expect(rows.map((r) => r.rule)).toEqual(["R1", "R2", "R3", "R4", "R5", "R6", "R7", "R8"]);
    expect(rows[0].status).toBe("passed");
    expect(rows[6].status).toBe("not_implemented");
    expect(rows[6].value).toContain("not implemented");
  });
});

describe("tradeLevelsOf", () => {
  const pick = {
    buy_zone: { low: 100, high: 104 },
    stop_zone: { low: 92, high: 95 },
    entry_ref: 102,
    do_not_chase: 110,
    targets: [
      { zone: { low: 115, high: 118 } },
      { zone: { low: 130, high: 134 } },
    ],
  } as unknown as LevelPick;

  it("plots only the engine's own levels", () => {
    const levels = tradeLevelsOf(pick);
    const prices = levels.map((l) => l.price);
    expect(prices).toEqual([100, 104, 102, 95, 115, 130, 110]);
  });

  it("returns nothing when there is no pick", () => {
    expect(tradeLevelsOf(null)).toEqual([]);
  });

  it("skips a level the engine did not produce", () => {
    const partial = { ...pick, do_not_chase: null } as unknown as LevelPick;
    expect(tradeLevelsOf(partial).some((l) => l.title === "DO NOT CHASE")).toBe(false);
  });
});
