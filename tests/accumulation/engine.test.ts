import { describe, expect, test } from "vitest";
import {
  aggregateBySession,
  aggregateBrokerPeriod,
  topBuyers,
  topSellers,
  participationBalance,
  concentration,
  persistence,
  replayPhase,
  scoreStock,
  snapshotHash,
  lastSessions,
  periodSessions,
  AD_PERIODS,
  type BrokerRow,
  type OhlcBar,
} from "@/lib/accumulation/engine";

const row = (d: string, s: string, b: string, bq: number, sq: number): BrokerRow => ({
  tradeDate: d, stockSymbol: s, brokerId: b, buyQty: bq, sellQty: sq, buyAmt: bq * 100, sellAmt: sq * 100,
});
const bar = (d: string, c: number, v: number | null = 1000): OhlcBar => ({ tradeDate: d, open: c, high: c, low: c, close: c, volume: v });

describe("periods", () => {
  test("exactly five periods, no 20 days", () => {
    expect(AD_PERIODS.map((p) => p.key)).toEqual(["today", "3d", "7d", "15d", "1m"]);
    expect(periodSessions("today")).toBe(1);
    expect(periodSessions("3d")).toBe(3);
    expect(periodSessions("7d")).toBe(7);
    expect(periodSessions("15d")).toBe(15);
    expect(periodSessions("1m")).toBe(22);
  });
  test("session windows use valid trading dates only", () => {
    const dates = ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"];
    expect(lastSessions(dates, 3)).toEqual(["2026-12-09", "2026-12-10", "2026-12-11"]);
    expect(lastSessions(dates, 1)).toEqual(["2026-12-11"]);
  });
});

describe("broker aggregation", () => {
  const rows = [
    row("2026-12-10", "NABIL", "58", 1000, 100),
    row("2026-12-10", "NABIL", "58", 500, 0), // second row, same broker/day
    row("2026-12-10", "NABIL", "17", 300, 900),
    row("2026-12-11", "NABIL", "58", 200, 800),
    row("2026-12-10", "HIDCL", "58", 9999, 0), // other symbol ignored
  ];
  test("gross/net by session, symbol filtered", () => {
    const sessions = aggregateBySession(rows, "NABIL");
    expect(sessions).toHaveLength(2);
    expect(sessions[0].grossBuyQty).toBe(1800);
    expect(sessions[0].grossSellQty).toBe(1000);
    expect(sessions[0].netQty).toBe(800);
    expect(sessions[0].netBuyers).toBe(1);
    expect(sessions[0].netSellers).toBe(1);
    expect(sessions[1].netQty).toBe(-600);
  });
  test("top buyers ranked by GROSS buy qty, not net", () => {
    const brokers = aggregateBrokerPeriod(aggregateBySession(rows, "NABIL"));
    // Broker 17: buy 300 sell 900 (net -600). Broker 58: buy 1700 sell 900 (net +800).
    // Gross buy order: 58 (1700) then 17 (300). Net-amount ranking would
    // still put 58 first here, so add a net-heavy small-gross broker:
    expect(topBuyers(brokers)[0].brokerId).toBe("58");
    expect(topSellers(brokers)[0].brokerId).toBe("58"); // both sell 900; tie keeps first seen
  });
  test("rank trap: high net, low gross must NOT top the buyer list", () => {
    const trap = [
      row("2026-12-10", "X", "A", 10000, 0),      // gross 10000, net +10000
      row("2026-12-10", "X", "B", 500, 0),        // gross 500, net +500
      row("2026-12-10", "X", "C", 9000, 9500),    // gross buy 9000, net -500
    ];
    const brokers = aggregateBrokerPeriod(aggregateBySession(trap, "X"));
    expect(topBuyers(brokers).map((b) => b.brokerId)).toEqual(["A", "C", "B"]);
    expect(topSellers(brokers)[0].brokerId).toBe("C");
  });
  test("concentration names its denominator", () => {
    const brokers = aggregateBrokerPeriod(aggregateBySession(rows, "NABIL"));
    const c = concentration(brokers);
    expect(c.top2BuySharePct).toBeGreaterThan(0);
    expect(c.top2BuySharePct).toBeLessThanOrEqual(100);
  });
});

function accSessions(n: number): ReturnType<typeof aggregateBySession> {
  const rows: BrokerRow[] = [];
  for (let i = 0; i < n; i++) {
    const d = `2026-12-${String(1 + i).padStart(2, "0")}`;
    rows.push(row(d, "NABIL", "58", 1000, 200));
    rows.push(row(d, "NABIL", "17", 600, 100));
  }
  return aggregateBySession(rows, "NABIL");
}
const pvNeutral = { price: "neutral" as const, volume: "neutral" as const, priceChangePct: 0.2, volumeRatio: 1.0, note: "" };
const sectorNeutral = { status: "neutral" as const, sector: "Banking", sectorChangePct: 0.1, relativeStrengthPct: 0.1, note: "" };

describe("persistence & phases", () => {
  test("streak and phase labels", () => {
    const p = persistence(accSessions(5), "ACCUMULATION");
    expect(p.streak).toBe(5);
    expect(p.phase).toBe("Weekly Activity");
    expect(persistence(accSessions(9), "ACCUMULATION").phase).toBe("Persistent Activity");
  });
  test("one-day spike after opposite day is Sudden Spike", () => {
    const rows = [
      row("2026-12-01", "NABIL", "58", 100, 900),
      row("2026-12-02", "NABIL", "58", 1000, 100),
    ];
    const p = persistence(aggregateBySession(rows, "NABIL"), "ACCUMULATION");
    expect(p.oneDaySpike).toBe(true);
  });
});

describe("replay (daily reconfirmation)", () => {
  test("confirm → weakening → invalidated on second opposite session", () => {
    const rows = [
      row("2026-12-01", "NABIL", "58", 1000, 100),
      row("2026-12-02", "NABIL", "58", 1000, 100),
      row("2026-12-03", "NABIL", "58", 100, 1000),
      row("2026-12-04", "NABIL", "58", 100, 1000),
    ];
    const r = replayPhase(aggregateBySession(rows, "NABIL"), "ACCUMULATION");
    expect(r.decisions.map((d) => d.decision)).toEqual(["RECONFIRMED", "RECONFIRMED", "WEAKENING", "INVALIDATED"]);
    expect(r.phaseStart).toBeNull();
  });
  test("missing dates (holidays) do not break the streak", () => {
    // No row for 2026-12-02/03 (holiday gap). Sessions list only has real days.
    const rows = [
      row("2026-12-01", "NABIL", "58", 1000, 100),
      row("2026-12-04", "NABIL", "58", 1000, 100),
      row("2026-12-05", "NABIL", "58", 1000, 100),
    ];
    const r = replayPhase(aggregateBySession(rows, "NABIL"), "ACCUMULATION");
    expect(r.decisions.every((d) => d.decision === "RECONFIRMED")).toBe(true);
    expect(r.confirmations).toBe(3);
  });
});

describe("scoring & qualification", () => {
  test("sustained accumulation qualifies; score is not probability", () => {
    const a = scoreStock({
      symbol: "NABIL", sessions: accSessions(6), direction: "ACCUMULATION",
      pv: pvNeutral, sector: sectorNeutral, participation: participationBalance(accSessions(6)), marketChangePct: 0.2, hasBacktest: false, latestIsStale: false,
    });
    expect(a.score.total).toBeGreaterThanOrEqual(55);
    expect(a.qualified).toBe(true);
    expect(a.status).toBe("BACKTEST PENDING"); // never CONFIRMED without validation
  });
  test("single-day spike does not qualify for the sustained list", () => {
    const rows = [
      row("2026-12-01", "NABIL", "58", 100, 900),
      row("2026-12-02", "NABIL", "58", 100, 900),
      row("2026-12-03", "NABIL", "58", 5000, 100),
    ];
    const a = scoreStock({
      symbol: "NABIL", sessions: aggregateBySession(rows, "NABIL"), direction: "ACCUMULATION",
      pv: pvNeutral, sector: sectorNeutral, participation: participationBalance(accSessions(6)), marketChangePct: 0, hasBacktest: false, latestIsStale: false,
    });
    expect(a.qualified).toBe(false);
  });
  test("distribution direction scores negative net flow", () => {
    const rows: BrokerRow[] = [];
    for (let i = 0; i < 5; i++) rows.push(row(`2026-12-0${i + 1}`, "NABIL", "58", 150, 1200));
    const a = scoreStock({
      symbol: "NABIL", sessions: aggregateBySession(rows, "NABIL"), direction: "DISTRIBUTION",
      pv: pvNeutral, sector: sectorNeutral, participation: participationBalance(accSessions(6)), marketChangePct: 0, hasBacktest: false, latestIsStale: false,
    });
    expect(a.netQty).toBeLessThan(0);
    expect(a.qualified).toBe(true);
  });
  test("CONFIRMED requires backtest validation + streak + evidence", () => {
    const a = scoreStock({
      symbol: "NABIL", sessions: accSessions(6), direction: "ACCUMULATION",
      pv: { price: "supports", volume: "supports", priceChangePct: 2, volumeRatio: 1.4, note: "" },
      participation: participationBalance(accSessions(6)),
      sector: { status: "supports", sector: "Banking", sectorChangePct: 1.2, relativeStrengthPct: 0.8, note: "" },
      marketChangePct: 0.5, hasBacktest: true, latestIsStale: false,
    });
    expect(a.status).toBe("CONFIRMED");
  });
});

describe("snapshot identity", () => {
  test("same rows → same hash; changed rows → different hash", () => {
    const rows = [row("2026-12-10", "NABIL", "58", 100, 50)];
    expect(snapshotHash("NABIL", rows)).toBe(snapshotHash("NABIL", [...rows]));
    expect(snapshotHash("NABIL", rows)).not.toBe(snapshotHash("NABIL", [row("2026-12-10", "NABIL", "58", 101, 50)]));
  });
});

describe("price/volume confirmation", () => {
  test("missing volume stays unavailable, never fabricated", async () => {
    const { priceVolumeConfirm } = await import("@/lib/accumulation/engine");
    const bars = [bar("2026-12-01", 100, null), bar("2026-12-02", 105, null)];
    const pv = priceVolumeConfirm(bars, "ACCUMULATION", ["2026-12-01", "2026-12-02"]);
    expect(pv.volume).toBe("unavailable");
    expect(pv.price).toBe("supports");
  });
});
