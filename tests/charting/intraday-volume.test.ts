import { describe, expect, it } from "vitest";

import {
  aggregateRealIntraday,
  isNepseSessionMinute,
  mergeSessionBars,
  type AggBar,
} from "@/lib/charting/intraday-calendar";

const at = (iso: string) => Math.floor(Date.parse(iso) / 1000);

describe("intraday volume rules", () => {
  it("never adds the same minute twice when two sources overlap", () => {
    const stored: AggBar[] = [{ t: 1000, o: 500, h: 510, l: 495, c: 505, v: 1200 }];
    const live: AggBar[] = [{ t: 1000, o: 500, h: 512, l: 494, c: 508, v: 1200 }];
    const merged = mergeSessionBars(stored, live);
    expect(merged).toHaveLength(1);
    expect(merged[0].v).toBe(1200); // not 2400
    expect(merged[0].h).toBe(512);
    expect(merged[0].l).toBe(494);
    expect(merged[0].c).toBe(508);
  });

  it("keeps a known volume when the other side has none", () => {
    const merged = mergeSessionBars(
      [{ t: 1000, o: 1, h: 1, l: 1, c: 1, v: null }],
      [{ t: 1000, o: 1, h: 1, l: 1, c: 1, v: 700 }],
    );
    expect(merged[0].v).toBe(700);
  });

  it("keeps volume unknown instead of inventing zero", () => {
    const merged = mergeSessionBars(
      [{ t: 1000, o: 1, h: 1, l: 1, c: 1, v: null }],
      [{ t: 1000, o: 1, h: 1, l: 1, c: 1, v: null }],
    );
    expect(merged[0].v).toBeNull();
  });

  it("sums distinct minutes into a 5-minute bucket", () => {
    const open = at("2026-12-14T05:15:00Z"); // 11:00 NPT Monday
    const rows = [0, 1, 2, 3, 4].map((i) => ({
      ts: open + i * 60,
      open: 500 + i,
      high: 505 + i,
      low: 495 + i,
      close: 501 + i,
      volume: 100,
    }));
    const bars = aggregateRealIntraday(rows, 5);
    expect(bars).toHaveLength(1);
    expect(bars[0].t).toBe(open);
    expect(bars[0].o).toBe(500);
    expect(bars[0].h).toBe(509);
    expect(bars[0].l).toBe(495);
    expect(bars[0].c).toBe(505);
    expect(bars[0].v).toBe(500);
  });

  it("drops minutes outside the session and never pads a bucket", () => {
    const open = at("2026-12-14T05:15:00Z");
    const rows = [
      { ts: open - 60, open: 1, high: 1, low: 1, close: 1, volume: 10 },
      { ts: open, open: 500, high: 500, low: 500, close: 500, volume: 10 },
      { ts: open + 4 * 3600, open: 1, high: 1, low: 1, close: 1, volume: 10 },
    ];
    const bars = aggregateRealIntraday(rows, 15);
    expect(bars).toHaveLength(1);
    expect(bars[0].t).toBe(open);
    expect(bars[0].v).toBe(10);
  });

  it("uses the era-aware trading week (Sunday trades before 6 Apr 2026)", () => {
    const sundayBefore = at("2026-03-15T05:45:00Z"); // 11:30 NPT Sunday (not a holiday)
    const sundayAfter = at("2026-05-10T05:45:00Z"); // 11:30 NPT Sunday
    const monday = at("2026-12-14T05:45:00Z"); // 11:30 NPT Monday
    expect(isNepseSessionMinute(sundayBefore)).toBe(true);
    expect(isNepseSessionMinute(sundayAfter)).toBe(false);
    expect(isNepseSessionMinute(monday)).toBe(true);
  });

  it("rejects a pre-open or post-close minute", () => {
    expect(isNepseSessionMinute(at("2026-12-14T05:14:00Z"))).toBe(false); // 10:59 NPT
    expect(isNepseSessionMinute(at("2026-12-14T09:15:00Z"))).toBe(false); // 15:00 NPT
  });
});
