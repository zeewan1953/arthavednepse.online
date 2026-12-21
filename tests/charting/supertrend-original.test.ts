import { describe, expect, test } from "vitest";
import { atr, supertrend } from "@/lib/charting/indicators";
import type { Bar } from "@/lib/charting/indicators";

function barsFromCloses(closes: number[]): Bar[] {
  return closes.map((c, i) => ({
    t: 1700000000 + i * 86400,
    o: i === 0 ? c : closes[i - 1],
    h: Math.max(c, i === 0 ? c : closes[i - 1]) * 1.005,
    l: Math.min(c, i === 0 ? c : closes[i - 1]) * 0.995,
    c,
    v: 10000,
  }));
}

describe("supertrend original algorithm", () => {
  test("rises with price, falls on a strong drop, flips back on recovery", () => {
    const closes: number[] = [];
    let p = 100;
    for (let i = 0; i < 30; i++) { p += 1; closes.push(p); } // 101..130 up
    for (let i = 0; i < 15; i++) { p -= 2; closes.push(p); } // down to 100
    for (let i = 0; i < 15; i++) { p += 2; closes.push(p); } // back up
    const bars = barsFromCloses(closes);
    const st = supertrend(bars, 10, 3);
    expect(st.up.length + st.down.length).toBe(bars.length - 10);
    expect(st.up.length).toBeGreaterThan(0);
    expect(st.down.length).toBeGreaterThan(0);
    // Last bar of the recovery leg is on the up band (below price).
    const lastT = bars[bars.length - 1].t;
    expect(st.up.some((x) => x.time === lastT)).toBe(true);
    // No duplicate times across the two segments.
    const times = [...st.up, ...st.down].map((x) => x.time);
    expect(new Set(times).size).toBe(times.length);
    // Values are finite and positive.
    for (const x of [...st.up, ...st.down]) {
      expect(Number.isFinite(x.value)).toBe(true);
      expect(x.value).toBeGreaterThan(0);
    }
  });

  test("settings change the line: (10,3) vs (10,2) vs different period", () => {
    const closes: number[] = [];
    let p = 100;
    for (let i = 0; i < 80; i++) { p += Math.sin(i / 7) * 2; closes.push(Math.max(20, p)); }
    const bars = barsFromCloses(closes);
    const a = supertrend(bars, 10, 3);
    const b = supertrend(bars, 10, 2);
    const c = supertrend(bars, 14, 3);
    const joined = (s: { up: Array<{ time: number; value: number }>; down: Array<{ time: number; value: number }> }) =>
      [...s.up, ...s.down].sort((x, y) => x.time - y.time).map((x) => x.value).join(",");
    expect(joined(a)).not.toBe(joined(b));
    expect(joined(a)).not.toBe(joined(c));
    // Shorter period starts earlier: more points.
    expect(c.up.length + c.down.length).toBeLessThan(a.up.length + a.down.length);
  });

  test("empty or short input gives no fake line", () => {
    expect(supertrend([], 10, 3)).toEqual({ up: [], down: [] });
    expect(supertrend(barsFromCloses([100, 101, 102]), 10, 3)).toEqual({ up: [], down: [] });
    expect(atr([], 10)).toEqual([]);
  });

  test("prefix stability: old values do not change when new bars arrive", () => {
    const closes: number[] = [];
    let p = 100;
    for (let i = 0; i < 120; i++) { p += Math.sin(i / 9) * 3; closes.push(Math.max(20, p)); }
    const full = barsFromCloses(closes);
    const prefix = full.slice(0, 100);
    const a = supertrend(prefix, 10, 3);
    const b = supertrend(full, 10, 3);
    const cut = prefix[prefix.length - 1].t;
    const upto = (s: { up: Array<{ time: number; value: number }>; down: Array<{ time: number; value: number }> }) => ({
      up: s.up.filter((x) => x.time <= cut),
      down: s.down.filter((x) => x.time <= cut),
    });
    expect(upto(b)).toEqual(upto(a));
  });

  test("ATR feeds the same Wilder values the band uses", () => {
    const bars = barsFromCloses(Array.from({ length: 40 }, (_, i) => 100 + i));
    const a = atr(bars, 10);
    expect(a.length).toBe(bars.length - 1);
    expect(a[0].value).toBeGreaterThan(0);
    expect(a.every((x) => Number.isFinite(x.value) && x.value > 0)).toBe(true);
  });
});
