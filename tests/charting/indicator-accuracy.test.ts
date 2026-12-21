import { describe, expect, it } from "vitest";
import { aroon, ichimoku } from "@/lib/charting/indicators";
import type { Bar } from "@/lib/charting/indicators";
import { indicatorPoints } from "@/lib/venus/indicator";

// Synthetic fixtures are confined to tests.
const bars: Bar[] = Array.from({length: 230}, (_, i) => ({
  t: 1700000000 + i * 86400, o: 100 + i, h: 102 + i, l: 99 + i, c: 101 + i, v: 1000,
}));
describe("indicator calculations", () => {
  it("places Aroon up at 100 on a new high", () => {
    const a = aroon(bars, 14);
    expect(a.up.at(-1)?.value).toBe(100);
    expect(a.down.at(-1)?.value).toBe(0);
  });
  it("displaces Ichimoku spans and lagging close by the configured offset", () => {
    const i = ichimoku(bars, 9, 26, 52);
    expect(i.senkouA[0].time).toBe(bars[50].t);
    expect(i.chikou[0]).toEqual({time: bars[0].t, value: bars[25].c});
  });
  it("keeps Venus indicator values stable when future bars are appended", () => {
    const a = indicatorPoints(bars.slice(0, 215));
    expect(a).toEqual(indicatorPoints(bars).slice(0, 215));
    expect(a[198]).toBeNull();
    expect(a[199]?.rsi).toBe(100);
  });
});
