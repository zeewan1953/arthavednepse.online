/**
 * Atharv gateway tests. Mock stores and a mock collector: no network,
 * no database, no writes. The point is the contract: stored first,
 * honest freshness, conflicts stay null, unknown volume stays null.
 */
import { describe, expect, it, vi } from "vitest";

import {
  requestData,
  SUPPORTED_INTRADAY_MINUTES,
  latestTradingDayOnOrBefore,
  type GatewayRequest,
} from "@/lib/agent/intel/gateway";
import type { ControllerResult } from "@/lib/agent/intel/controller";
import { nptToday } from "@/lib/agent/intel/gateway";

const NOW = Date.parse("2026-12-14T10:00:00Z");

function bar(tradeDate: string, close: number) {
  return { tradeDate, open: close, high: close, low: close, close, volume: 1000 };
}

function controllerResult(partial: Partial<ControllerResult>): ControllerResult {
  return {
    requestId: "test-1",
    dataset: "daily-bars",
    status: "verified",
    sources: [{ sourceId: "merolagani", ok: true, candidates: 1, durationMs: 5 }],
    records: [],
    canonical: [],
    written: 0,
    cached: false,
    durationMs: 5,
    notes: [],
    ...partial,
  };
}

function makeDeps() {
  return {
    now: () => NOW,
    readDaily: vi.fn(async () => [bar("2026-12-10", 500), bar("2026-12-11", 510)]),
    readIntraday: vi.fn(async () => [
      { ts: Math.floor(Date.parse("2026-12-14T05:15:00Z") / 1000), open: 500, high: 505, low: 498, close: 503, volume: null },
      { ts: Math.floor(Date.parse("2026-12-14T05:16:00Z") / 1000), open: 503, high: 506, low: 502, close: 505, volume: null },
    ]),
    readIndices: vi.fn(async () => [bar("2026-12-11", 2700)]),
    readBroker: vi.fn(async () => [{ brokerCode: "58", purchaseAmt: 100, sellAmt: 50 }]),
    readFloorsheetCount: vi.fn(async () => 36000),
    readCorporateActions: vi.fn(async () => []),
    collect: vi.fn(async () => controllerResult({})),
  };
}

describe("daily-bars", () => {
  it("returns stored bars with one consistent shape, no collection", async () => {
    const deps = makeDeps();
    const r = await requestData({ dataset: "daily-bars", symbol: "NABIL", to: "2026-12-11" }, deps as never);
    expect(r.ok).toBe(true);
    expect(r.provider).toBe("Atharv");
    expect(r.dataset).toBe("daily-bars");
    expect(r.collected).toBe(false);
    expect(r.freshness).toBe("fresh");
    expect(r.verification).toBe("stored");
    expect(r.source).toContain("ohlcv_daily");
    expect(deps.collect).not.toHaveBeenCalled();
    const data = r.data as Record<string, { close: number }[]>;
    expect(data.NABIL).toHaveLength(2);
  });

  it("collects live only when allowed and stored data is stale", async () => {
    const deps = makeDeps();
    deps.readDaily.mockResolvedValue([bar("2026-12-01", 480)]);
    deps.collect.mockResolvedValue(
      controllerResult({
        records: [
          {
            dataset: "daily-bars", symbol: "NABIL", tradeDate: "2026-12-11", status: "verified",
            values: { open: 505, high: 515, low: 500, close: 512, volume: 2000 },
            decisions: [], sources: ["merolagani"], conflicts: [], notes: [],
          } as never,
        ],
      }),
    );
    const r = await requestData({ dataset: "daily-bars", symbol: "NABIL", to: "2026-12-11", allowCollect: true }, deps as never);
    expect(deps.collect).toHaveBeenCalledTimes(1);
    expect(r.collected).toBe(true);
    expect(r.verification).toBe("verified");
    const data = r.data as Record<string, { tradeDate: string; close: number }[]>;
    expect(data.NABIL.some((b) => b.tradeDate === "2026-12-11" && b.close === 512)).toBe(true);
  });

  it("does not collect when stored data is stale and collection is off", async () => {
    const deps = makeDeps();
    deps.readDaily.mockResolvedValue([bar("2026-12-01", 480)]);
    const r = await requestData({ dataset: "daily-bars", symbol: "NABIL", to: "2026-12-11" }, deps as never);
    expect(deps.collect).not.toHaveBeenCalled();
    expect(r.collected).toBe(false);
    expect(r.freshness).toBe("stale");
  });

  it("keeps a conflict as null, never a guessed number", async () => {
    const deps = makeDeps();
    deps.readDaily.mockResolvedValue([]);
    deps.collect.mockResolvedValue(
      controllerResult({
        status: "conflict",
        records: [
          {
            dataset: "daily-bars", symbol: "NABIL", tradeDate: "2026-12-11", status: "conflict",
            values: {}, decisions: [{ field: "close", value: null, sourceId: null, reason: "disagree", confidence: 0 }],
            sources: ["merolagani", "nepsetrading"], conflicts: ["close: 512 vs 520"], notes: [],
          } as never,
        ],
      }),
    );
    const r = await requestData({ dataset: "daily-bars", symbol: "NABIL", to: "2026-12-11", allowCollect: true }, deps as never);
    expect(r.verification).toBe("conflict");
    expect(r.missingFields).toContain("close");
    const data = r.data as Record<string, { close: number | null }[]>;
    expect(data.NABIL[0].close).toBeNull();
  });

  it("rejects a market-wide daily request with no symbol", async () => {
    const r = await requestData({ dataset: "daily-bars" }, makeDeps() as never);
    expect(r.ok).toBe(false);
    expect(r.error).toContain("needs symbol");
  });
});

describe("intraday", () => {
  it("returns stored bars, unknown volume stays null", async () => {
    const deps = makeDeps();
    const r = await requestData({ dataset: "intraday", symbol: "NABIL", timeframeMinutes: 1, to: "2026-12-14", from: "2026-12-14" }, deps as never);
    expect(r.ok).toBe(true);
    const data = r.data as { bars: { v: number | null }[] };
    expect(data.bars.length).toBeGreaterThan(0);
    expect(data.bars.every((b) => b.v === null)).toBe(true);
    expect(r.missingFields).toContain("volume");
  });

  it("rejects an unsupported timeframe", async () => {
    const r = await requestData({ dataset: "intraday", symbol: "NABIL", timeframeMinutes: 7 }, makeDeps() as never);
    expect(r.ok).toBe(false);
    expect(r.error).toContain("one of");
    expect(SUPPORTED_INTRADAY_MINUTES).toEqual([1, 3, 5, 15, 30, 60]);
  });

  it("says missing when the store has no minutes", async () => {
    const deps = makeDeps();
    deps.readIntraday.mockResolvedValue([]);
    const r = await requestData({ dataset: "intraday", symbol: "NABIL", to: "2026-12-14", from: "2026-12-14" }, deps as never);
    expect(r.ok).toBe(false);
    expect(r.freshness).toBe("missing");
  });
});

describe("indices, broker, floorsheet, corporate actions", () => {
  it("serves stored index rows", async () => {
    const r = await requestData({ dataset: "indices", to: "2026-12-11" }, makeDeps() as never);
    expect(r.ok).toBe(true);
    expect(r.verification).toBe("stored");
  });

  it("serves verified broker rows for the latest trading day", async () => {
    const r = await requestData({ dataset: "broker-summary", to: "2026-12-14" }, makeDeps() as never);
    expect(r.ok).toBe(true);
    expect((r.data as unknown[]).length).toBe(1);
  });

  it("serves floorsheet meta without inventing trades", async () => {
    const r = await requestData({ dataset: "floorsheet-meta", to: "2026-12-14" }, makeDeps() as never);
    expect(r.ok).toBe(true);
    expect((r.data as { trades: number }).trades).toBe(36000);
  });

  it("marks corporate actions as stored with unknown freshness", async () => {
    const r = await requestData({ dataset: "corporate-actions", symbol: "NABIL" }, makeDeps() as never);
    expect(r.ok).toBe(true);
    expect(r.freshness).toBe("unknown");
  });
});

describe("contract edges", () => {
  it("answers unsupported for an unknown dataset", async () => {
    const req = { dataset: "nope" } as unknown as GatewayRequest;
    const r = await requestData(req, makeDeps() as never);
    expect(r.ok).toBe(false);
    expect(r.verification).toBe("unsupported");
  });

  it("never throws on a store error", async () => {
    const deps = makeDeps();
    deps.readDaily.mockRejectedValue(new Error("db down"));
    const r = await requestData({ dataset: "daily-bars", symbol: "NABIL" }, deps as never);
    expect(r.ok).toBe(false);
    expect(r.error).toContain("db down");
  });

  it("latestTradingDayOnOrBefore finds a trading day", () => {
    const d = latestTradingDayOnOrBefore(nptToday(Date.now()));
    expect(d.length).toBe(10);
  });
});
