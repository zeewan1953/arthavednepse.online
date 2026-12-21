import { describe, expect, it } from "vitest";
import { extendLine, parallelEdge, FIB_DEFAULTS, parseLevels } from "../../src/components/level/chart/drawing-geometry";

describe("drawing geometry", () => {
  it("extends rays in the direction of the second point", () => {
    expect(extendLine({ x: 0, y: 0 }, { x: 3, y: 4 }, 5, false))
      .toEqual([{ x: 0, y: 0 }, { x: 6, y: 8 }]);
  });
  it("extends a line in both directions", () => {
    expect(extendLine({ x: 0, y: 0 }, { x: 10, y: 0 }, 20, true))
      .toEqual([{ x: -20, y: 0 }, { x: 30, y: 0 }]);
  });
  it("keeps a channel parallel to its base", () => {
    expect(parallelEdge({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 4, y: 3 }))
      .toEqual([{ x: 0, y: 3 }, { x: 10, y: 3 }]);
  });
  it("handles coincident anchors", () => {
    const p = { x: 2, y: 4 };
    expect(extendLine(p, p, 5, true)).toEqual([p, p]);
    expect(parallelEdge(p, p, p)).toEqual([p, p]);
  });
  it("validates and sorts custom Fibonacci levels", () => {
    expect(parseLevels("1, 0.618, 0, 0.618")).toEqual([0, 0.618, 1]);
    expect(parseLevels("0, nope")).toBeNull();
    expect(parseLevels("0,")).toBeNull();
    expect(parseLevels("101")).toBeNull();
    for (const levels of Object.values(FIB_DEFAULTS)) {
      expect(parseLevels(levels.join(", "))).toEqual(levels);
    }
  });
});
