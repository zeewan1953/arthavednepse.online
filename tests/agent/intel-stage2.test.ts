import { describe, expect, it } from "vitest";

import {
  meroDailyCandidates,
  meroDate,
  parseFloorsheetPage,
  parseNepseTradingTable,
} from "@/lib/agent/intel/sources";
import { capabilityMatrix, sourceById } from "@/lib/agent/intel/datasets";
import { addMinuteVolume, aggregateRealIntraday, knownMinuteVolume } from "@/lib/charting/intraday-calendar";

const NOW = new Date("2026-12-14T18:00:00+05:45").getTime();
const at = (iso: string) => Math.floor(Date.parse(iso) / 1000);

describe("MeroLagani adapter (probed 2026-12-14)", () => {
  it("parses the market timestamp", () => {
    expect(meroDate("2026/12/14 03:00:00")).toBe("2026-12-14");
    expect(meroDate(undefined)).toBeNull();
  });

  it("maps turnover rows to daily bars with cumulative daily volume", () => {
    const rows = meroDailyCandidates(
      [{ s: "NABIL", op: 550, h: 555, l: 545, lp: 550, q: 70116, t: 38578820.3 }],
      "2026-12-14",
      NOW,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].values).toEqual({ open: 550, high: 555, low: 545, close: 550, volume: 70116 });
    expect(rows[0].dataset).toBe("daily-bars");
  });

  it("drops rows without a full day OHLC instead of guessing", () => {
    const rows = meroDailyCandidates(
      [{ s: "ZZZ", op: 0, h: 0, l: 0, lp: 0, q: 0, t: 0 }],
      "2026-12-14",
      NOW,
    );
    expect(rows).toHaveLength(0);
  });

  it("registers the adapter evidence in the capability matrix", () => {
    const mero = sourceById("merolagani")!;
    expect(mero.gives.some((g) => g.dataset === "floorsheet")).toBe(true);
    expect(capabilityMatrix().some((m) => m.sourceId === "merolagani" && m.dataset === "daily-bars" && m.allowed)).toBe(true);
  });
});

describe("NepseTrading adapter (probed 2026-12-14)", () => {
  const html = `<table><tr><th>Symbol ↑</th><th>LTP</th><th>Change</th><th>% Change</th><th>Open</th><th>High</th><th>Low</th><th>Prev. close</th><th>Volume</th><th>Turnover (Rs)</th></tr>
  <tr><td>NABILNabil Bank Limited</td><td>550.00</td><td>−4.00</td><td>−0.72%</td><td>550.00</td><td>555.00</td><td>545.00</td><td>554.00</td><td>70,116</td><td>38,578,820</td></tr></table>`;

  it("parses the full-market table and splits the glued symbol", () => {
    const rows = parseNepseTradingTable(html, NOW, "2026-12-14");
    expect(rows).toHaveLength(1);
    expect(rows[0].symbol).toBe("NABIL");
    expect(rows[0].values).toEqual({ open: 550, high: 555, low: 545, close: 550, volume: 70116 });
  });

  it("registers daily-bars for nepsetrading", () => {
    expect(sourceById("nepsetrading")!.gives.some((g) => g.dataset === "daily-bars")).toBe(true);
  });
});

describe("MeroLagani floorsheet parser", () => {
  const html = `<table><tr><th>#</th><th>Transact. No.</th><th>Symbol</th><th>Buyer</th><th>Seller</th><th>Quantity</th><th>Rate</th><th>Amount</th></tr>
  <tr><td>1</td><td>2026121405011297</td><td>AHL</td><td>57</td><td>45</td><td>10</td><td>395.10</td><td>3,951.00</td></tr>
  <tr><td>2</td><td>2026121405011062</td><td>BBC</td><td>1</td><td>2</td><td>999</td><td>1.00</td><td>1.00</td></tr></table>`;

  it("keeps only rows where amount = quantity x rate", () => {
    const tickets = parseFloorsheetPage(html);
    expect(tickets).toHaveLength(1);
    expect(tickets[0]).toMatchObject({ symbol: "AHL", quantity: 10, rate: 395.1 });
  });
});

describe("volume semantics (stage 2)", () => {
  const open = at("2026-12-14T05:15:00Z"); // 11:00 NPT Monday

  it("unknown minute volume stays null, never becomes 0", () => {
    expect(knownMinuteVolume(null)).toBeNull();
    expect(knownMinuteVolume(undefined)).toBeNull();
    expect(addMinuteVolume(null, null)).toBeNull();
    expect(addMinuteVolume(100, null)).toBe(100);
    expect(addMinuteVolume(null, 50)).toBe(50);
  });

  it("price-only ticks aggregate to null volume at every timeframe", () => {
    const rows = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => ({
      ts: open + i * 60, open: 500, high: 500, low: 500, close: 500, volume: null,
    }));
    for (const m of [1, 3, 5, 15, 30, 60]) {
      const bars = aggregateRealIntraday(rows as never, m);
      expect(bars.every((b) => b.v === null)).toBe(true);
    }
  });

  it("distinct known minutes sum exactly once per timeframe", () => {
    const rows = Array.from({ length: 60 }, (_, i) => ({
      ts: open + i * 60, open: 500 + i, high: 505 + i, low: 495 + i, close: 501 + i, volume: 10,
    }));
    for (const [m, expectedBars, expectedEach] of [
      [1, 60, 10], [3, 20, 30], [5, 12, 50], [15, 4, 150], [30, 2, 300], [60, 1, 600],
    ] as const) {
      const bars = aggregateRealIntraday(rows, m);
      expect(bars).toHaveLength(expectedBars);
      expect(bars.every((b) => b.v === expectedEach)).toBe(true);
      expect(bars.reduce((s, b) => s + (b.v ?? 0), 0)).toBe(600);
    }
  });

  it("re-aggregating an already aggregated minute never double-counts", () => {
    const rows = Array.from({ length: 10 }, (_, i) => ({
      ts: open + i * 60, open: 500, high: 500, low: 500, close: 500, volume: 7,
    }));
    const once = aggregateRealIntraday(rows, 5);
    const twice = aggregateRealIntraday(
      once.map((b) => ({ ts: b.t, open: b.o, high: b.h, low: b.l, close: b.c, volume: b.v })),
      5,
    );
    expect(twice).toEqual(once);
  });

  it("keeps the sample-based duplicate-volume rule: larger known wins, never summed", async () => {
    const { mergeSessionBars } = await import("@/lib/charting/intraday-calendar");
    const merged = mergeSessionBars(
      [{ t: open, o: 500, h: 505, l: 495, c: 501, v: 1200 }],
      [{ t: open, o: 500, h: 505, l: 495, c: 501, v: 1200 }],
    );
    expect(merged[0].v).toBe(1200);
  });

});
