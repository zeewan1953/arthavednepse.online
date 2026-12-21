/**
 * Atharv — central data gateway (foundation).
 *
 * One door for application data. It reads the existing verified store
 * first. Only when the stored data is missing or stale does it ask the
 * intel controller to collect from approved sources, and only then when
 * the caller allows collection. Nothing here writes to a database,
 * changes a schema, or moves an application route. Legacy paths keep
 * serving until each one is compared and switched later.
 *
 * Volume rules (unchanged): unknown volume stays null, never 0.
 * Cumulative daily volume is never put on a minute candle. Intraday
 * buckets come from real 1-minute rows only, through the same session
 * aggregation the chart uses.
 */

import { aggregateRealIntraday } from "@/lib/charting/intraday-calendar";
import { isNepseTradingDay } from "@/lib/charting/calendar";
import { runRequest, type ControllerResult, type DataRequest } from "./controller";
import type { CandidateRecord, VerifiedRecord } from "./verify";
import type { DatasetId } from "./datasets";

export type GatewayDataset =
  | "daily-bars"
  | "intraday"
  | "indices"
  | "floorsheet-meta"
  | "broker-summary"
  | "broker-stock-flow"
  | "corporate-actions";

export type GatewayRequest = {
  dataset: GatewayDataset;
  /** One symbol, or several. Empty means: all symbols for market-wide sets. */
  symbol?: string;
  symbols?: string[];
  /** Intraday only: 1, 3, 5, 15, 30, 60 (minutes). */
  timeframeMinutes?: number;
  /** Intraday only: keep only the newest N bars that end at `to`. */
  countback?: number;
  /** YYYY-MM-DD. Daily-bars and indices: range end. Intraday: window end day. */
  to?: string;
  /** YYYY-MM-DD. Daily range start (default: 365 days before `to`). */
  from?: string;
  /** Days for daily-bars (default 365). */
  days?: number;
  /** Allow live collection when stored data is stale or missing. */
  allowCollect?: boolean;
  /** Response must be verified. Default false: stale stored data is returned and marked. */
  requireFresh?: boolean;
};

export type GatewayBar = {
  tradeDate: string;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  volume: number | null;
};

export type GatewayResponse = {
  ok: boolean;
  provider: "Atharv";
  dataset: GatewayDataset;
  /** Exactly what was asked, echoed back. */
  params: GatewayRequest;
  data: unknown;
  /** One line: who gave the latest row, and when the store last moved. */
  source: string | null;
  /** Time of the newest row in `data` (epoch ms), or null when empty. */
  dataTimestamp: number | null;
  freshness: "fresh" | "stale" | "missing" | "unknown";
  verification: "verified" | "stored" | "conflict" | "incomplete" | "none" | "unsupported";
  missingFields: string[];
  collected: boolean;
  fromCache: boolean;
  error: string | null;
  notes: string[];
};

/** Seconds a stored answer stays "fresh" per dataset. Same numbers as the SWR cache in `udf.ts`. */
export const FRESHNESS_MS: Record<GatewayDataset, number> = {
  "daily-bars": 30_000,
  intraday: 30_000,
  indices: 60_000,
  "floorsheet-meta": 300_000,
  "broker-summary": 60_000,
  "broker-stock-flow": 60_000,
  "corporate-actions": 3_600_000,
};

export const SUPPORTED_INTRADAY_MINUTES = [1, 3, 5, 15, 30, 60] as const;

type Deps = {
  now: () => number;
  readDaily: (symbol: string, fromSec: number, toSec: number, countback?: number) => Promise<GatewayBar[]>;
  readIntraday: (symbol: string, from?: number, to?: number, limit?: number) => Promise<Array<{ ts: number; open: number; high: number; low: number; close: number; volume: number | null }>>;
  readIndices: () => Promise<Array<{ tradeDate: string; open: number; high: number; low: number; close: number; volume: number | null }>>;
  readBroker: (date: string) => Promise<unknown>;
  readBrokerStockFlow: (fromDate: string, toDate: string, symbol?: string) => Promise<unknown>;
  readFloorsheetCount: (date: string) => Promise<number>;
  readCorporateActions: (symbol: string) => Promise<unknown>;
  collect: (req: DataRequest) => Promise<ControllerResult>;
};

function dateToSec(date: string): number {
  return Math.floor(Date.parse(`${date}T00:00:00Z`) / 1000);
}

function secToDate(sec: number): string {
  return new Date(sec * 1000).toISOString().slice(0, 10);
}

/** Latest trading day on or before `date`. Walks back at most 10 days. */
export function latestTradingDayOnOrBefore(date: string): string {
  let d = date;
  for (let i = 0; i < 10; i++) {
    if (isNepseTradingDay(d)) return d;
    const prev = new Date(`${d}T00:00:00Z`);
    prev.setUTCDate(prev.getUTCDate() - 1);
    d = prev.toISOString().slice(0, 10);
  }
  return d;
}

/** NPT today (YYYY-MM-DD), computed without importing the database module. */
export function nptToday(nowMs: number): string {
  const npt = new Date(nowMs + (5 * 60 + 45) * 60_000);
  return npt.toISOString().slice(0, 10);
}

function verdictFromController(r: ControllerResult): { verification: GatewayResponse["verification"]; missing: string[]; source: string | null } {
  const missing = new Set<string>();
  for (const rec of r.records) {
    for (const d of rec.decisions) {
      if (d.value == null) missing.add(d.field);
    }
  }
  const source = r.sources.find((s) => s.ok)?.sourceId ?? null;
  if (r.status === "verified") return { verification: "verified", missing: [...missing], source };
  if (r.status === "conflict") return { verification: "conflict", missing: [...missing], source };
  if (r.status === "incomplete") return { verification: "incomplete", missing: [...missing], source };
  return { verification: "none", missing: [...missing], source };
}

function recordsToBars(records: VerifiedRecord[]): GatewayBar[] {
  return records.map((r) => ({
    tradeDate: r.tradeDate,
    open: r.values.open ?? null,
    high: r.values.high ?? null,
    low: r.values.low ?? null,
    close: r.values.close ?? null,
    volume: r.values.volume != null && r.values.volume > 0 ? r.values.volume : null,
  }));
}

function conflictRecordToBar(r: VerifiedRecord): GatewayBar {
  // A conflicted record never claims a value. Numbers stay null on purpose.
  return { tradeDate: r.tradeDate, open: null, high: null, low: null, close: null, volume: null };
}

function errorMessage(e: unknown): string {
  const m = (e as Error)?.message ?? "unknown error";
  return m.slice(0, 200);
}

function defaultDeps(): Deps {
  // Loaded late on purpose: the store modules carry `server-only` and open
  // databases at import time. The gateway logic stays testable with mocks
  // and this module never opens a database by itself.
  const lazy = <A extends unknown[], R>(load: () => Promise<(...args: A) => Promise<R>>) =>
    async (...args: A): Promise<R> => (await load())(...args) as R;
  return {
    now: () => Date.now(),
    readDaily: lazy(async () => {
      const { getDailyBars } = await import("@/lib/charting/store");
      return async (symbol: string, fromSec: number, toSec: number, countback?: number) => {
        const rows = await getDailyBars(symbol, fromSec, toSec, countback);
        return rows.map((r) => ({
          tradeDate: r.tradeDate,
          open: r.open == null ? null : Number(r.open),
          high: r.high == null ? null : Number(r.high),
          low: r.low == null ? null : Number(r.low),
          close: r.close == null ? null : Number(r.close),
          volume: r.volume == null || Number(r.volume) <= 0 ? null : Number(r.volume),
        }));
      };
    }),
    readIntraday: lazy(async () => (await import("@/lib/db")).getIntradayCandles),
    readIndices: lazy(async () => {
      const { getIndexDaily } = await import("@/lib/db");
      return async () => {
        const rows = await getIndexDaily("NEPSE Index", 240);
        return rows.map((r) => ({ tradeDate: r.tradeDate, open: r.open, high: r.high, low: r.low, close: r.close, volume: r.volume }));
      };
    }),
    readBroker: lazy(async () => (await import("@/lib/db")).getBrokerDailySummary),
    readBrokerStockFlow: lazy(async () => {
      const { getBrokerAggRange } = await import("@/lib/db");
      return async (fromDate: string, toDate: string, symbol?: string) =>
        getBrokerAggRange(fromDate, toDate, symbol);
    }),
    readFloorsheetCount: lazy(async () => (await import("@/lib/db")).getFloorsheetCount),
    readCorporateActions: lazy(async () => (await import("@/lib/charting/store")).getCorporateActions),
    collect: (req) =>
      runRequest(req, {
        now: () => Date.now(),
        writeCanonical: undefined,
        allowWrites: false,
        rawDir: undefined,
      }),
  };
}

/** Request data through Atharv. Stored data first; collect only when allowed. */
export async function requestData(
  req: GatewayRequest,
  deps: Deps = defaultDeps(),
): Promise<GatewayResponse> {
  const notes: string[] = [];
  const now = deps.now();
  const today = nptToday(now);
  const base: Omit<GatewayResponse, "ok" | "data" | "source" | "dataTimestamp" | "freshness" | "verification" | "missingFields" | "collected" | "error" | "notes"> & { notes: string[] } = {
    provider: "Atharv",
    dataset: req.dataset,
    params: req,
    fromCache: false,
    notes,
  };

  const fail = (verification: GatewayResponse["verification"], error: string, extra: Partial<GatewayResponse> = {}): GatewayResponse => ({
    ...base,
    ok: false,
    data: extra.data ?? null,
    source: extra.source ?? null,
    dataTimestamp: extra.dataTimestamp ?? null,
    freshness: extra.freshness ?? "missing",
    verification,
    missingFields: extra.missingFields ?? [],
    collected: extra.collected ?? false,
    error,
  });

  try {
    if (req.dataset === "daily-bars") {
      const symbols = req.symbols?.length ? req.symbols : req.symbol ? [req.symbol] : [];
      if (!symbols.length) return fail("unsupported", "daily-bars needs symbol or symbols");
      const to = req.to ?? today;
      const expectedLatest = latestTradingDayOnOrBefore(to);
      const days = Math.min(Math.max(req.days ?? 365, 1), 3650);
      const from = req.from ?? secToDate(dateToSec(to) - days * 86400);
      const toSec = dateToSec(to) + 86399;
      const fromSec = dateToSec(from);

      const stored: Record<string, GatewayBar[]> = {};
      let newest: string | null = null;
      for (const sym of symbols) {
        const rows = await deps.readDaily(sym.toUpperCase(), fromSec, toSec, 0);
        const inRange = rows.filter((r) => r.tradeDate >= from && r.tradeDate <= to);
        stored[sym.toUpperCase()] = inRange;
        const last = inRange[inRange.length - 1]?.tradeDate ?? null;
        if (last && (!newest || last > newest)) newest = last;
      }

      const hasAll = symbols.every((s) => (stored[s.toUpperCase()]?.length ?? 0) > 0);
      const isFresh = newest != null && newest >= expectedLatest;
      const ageMs = newest ? now - dateToSec(newest) * 1000 : Number.POSITIVE_INFINITY;
      const withinWindow = ageMs <= FRESHNESS_MS["daily-bars"];
      // A completed past date never goes stale only when the store reaches
      // that date's latest trading day. An older newest row is stale even
      // for a past range.
      const historical = to < today && isFresh;
      const freshEnough = isFresh || withinWindow || historical;

      if ((hasAll && freshEnough) && !req.requireFresh) {
        return {
          ...base,
          ok: true,
          data: stored,
          source: "stored:ohlcv_daily",
          dataTimestamp: newest ? dateToSec(newest) * 1000 : null,
          freshness: isFresh ? "fresh" : historical ? "fresh" : "stale",
          verification: "stored",
          missingFields: [],
          collected: false,
          error: null,
        };
      }

      if (req.allowCollect) {
        notes.push("stored data stale or missing; collecting from approved sources");
        const wanted = symbols.map((s) => s.toUpperCase());
        const result = await deps.collect({ dataset: "daily-bars", to, from });
        let data: Record<string, GatewayBar[]> = { ...stored };
        const byVerdict = verdictFromController(result);
        // Merge collected rows over stored ones. Conflicts stay null on purpose.
        for (const rec of result.records) {
          if (!wanted.includes(rec.symbol)) continue;
          const bar = rec.status === "conflict" ? conflictRecordToBar(rec) : recordsToBars([rec])[0];
          if (!bar) continue;
          const list = data[rec.symbol] ?? [];
          const idx = list.findIndex((b) => b.tradeDate === bar.tradeDate);
          if (idx >= 0) list[idx] = { ...list[idx], ...bar, volume: bar.volume ?? list[idx].volume };
          else list.push(bar);
          data[rec.symbol] = list.sort((a, b) => a.tradeDate.localeCompare(b.tradeDate));
        }
        const newestCollected = result.records.map((r) => r.tradeDate).sort().pop() ?? null;
        const anyData = Object.values(data).some((l) => l.length > 0);
        return {
          ...base,
          ok: anyData,
          data,
          source: byVerdict.source,
          dataTimestamp: newestCollected ? dateToSec(newestCollected) * 1000 : newest ? dateToSec(newest) * 1000 : null,
          freshness: anyData ? "fresh" : "missing",
          verification: anyData ? byVerdict.verification : byVerdict.verification === "none" ? "none" : byVerdict.verification,
          missingFields: byVerdict.missing,
          collected: true,
          error: anyData ? null : "no verified rows collected",
        };
      }

      if (hasAll) {
        return {
          ...base,
          ok: !req.requireFresh,
          data: stored,
          source: "stored:ohlcv_daily",
          dataTimestamp: newest ? dateToSec(newest) * 1000 : null,
          freshness: isFresh ? "fresh" : "stale",
          verification: "stored",
          missingFields: [],
          collected: false,
          error: req.requireFresh ? "stored data is stale and collection is not allowed" : null,
        };
      }

      return fail("none", "no stored daily bars and collection not allowed", {
        data: stored,
        freshness: "missing",
      });
    }

    if (req.dataset === "intraday") {
      const symbol = req.symbol?.toUpperCase();
      if (!symbol) return fail("unsupported", "intraday needs symbol");
      const minutes = req.timeframeMinutes ?? 1;
      if (!(SUPPORTED_INTRADAY_MINUTES as readonly number[]).includes(minutes)) {
        return fail("unsupported", `intraday minutes must be one of ${SUPPORTED_INTRADAY_MINUTES.join(", ")}`);
      }
      const to = req.to ?? today;
      // With countback and no explicit from, read a wide window ending at
      // `to` (120 calendar days) so sparse symbols still fill the request.
      // The store read returns the newest minutes in that window; bars are
      // then sliced to the newest `countback` below.
      const from = req.from ?? (req.countback ? secToDate(dateToSec(to) - 120 * 86400) : to);
      const fromSec = dateToSec(from);
      const toSec = dateToSec(to) + 86399;

      const rows = await deps.readIntraday(symbol, fromSec, toSec, 40000);
      const aggregated = aggregateRealIntraday(
        rows.map((r) => ({ ts: r.ts, open: r.open, high: r.high, low: r.low, close: r.close, volume: r.volume ?? null })),
        minutes,
      );
      // Verified shape only: drop any bar with a non-finite or non-positive
      // price, or an impossible range. Nothing is repaired or invented.
      // Session alignment, ordering and de-duplication already happened
      // inside aggregateRealIntraday (session-anchored NPT buckets).
      let bars = aggregated.filter(
        (b) =>
          [b.o, b.h, b.l, b.c].every((n) => Number.isFinite(n) && n > 0) &&
          b.h >= b.l && b.h >= Math.max(b.o, b.c) && b.l <= Math.min(b.o, b.c),
      );
      if (req.countback && req.countback > 0 && bars.length > req.countback) {
        bars = bars.slice(-req.countback);
      }
      const newestTs = bars[bars.length - 1]?.t ?? null;
      const ageMs = newestTs != null ? now - newestTs * 1000 : Number.POSITIVE_INFINITY;
      const fresh = newestTs != null && ageMs <= FRESHNESS_MS.intraday;
      const historical = to < today;

      if (bars.length && (fresh || historical || !req.requireFresh)) {
        return {
          ...base,
          ok: true,
          data: { symbol, minutes, bars },
          source: "stored:intraday_candles",
          dataTimestamp: newestTs != null ? newestTs * 1000 : null,
          freshness: fresh || historical ? "fresh" : "stale",
          verification: "stored",
          missingFields: bars.some((b) => b.v == null) ? ["volume"] : [],
          collected: false,
          error: null,
        };
      }

      if (req.allowCollect) {
        notes.push("no permitted per-minute volume source; returning stored price bars only");
      }
      return fail(bars.length ? "incomplete" : "none", "no stored intraday bars in range", {
        data: bars.length ? { symbol, minutes, bars } : null,
        freshness: bars.length ? "stale" : "missing",
        missingFields: bars.length ? ["volume"] : [],
      });
    }

    if (req.dataset === "indices") {
      const rows = await deps.readIndices();
      const newest = rows[rows.length - 1]?.tradeDate ?? null;
      const expected = latestTradingDayOnOrBefore(req.to ?? today);
      const fresh = newest != null && newest >= expected;
      return {
        ...base,
        ok: rows.length > 0,
        data: rows,
        source: "stored:index_daily",
        dataTimestamp: newest ? dateToSec(newest) * 1000 : null,
        freshness: rows.length ? (fresh ? "fresh" : "stale") : "missing",
        verification: rows.length ? "stored" : "none",
        missingFields: [],
        collected: false,
        error: rows.length ? null : "no stored index rows",
      };
    }

    if (req.dataset === "broker-summary") {
      const date = latestTradingDayOnOrBefore(req.to ?? today);
      const rows = await deps.readBroker(date);
      const list = Array.isArray(rows) ? rows : [];
      return {
        ...base,
        ok: list.length > 0,
        data: rows,
        source: "stored:merolagani_broker_daily",
        dataTimestamp: list.length ? dateToSec(date) * 1000 : null,
        freshness: list.length ? "fresh" : "missing",
        verification: list.length ? "stored" : "none",
        missingFields: [],
        collected: false,
        error: list.length ? null : `no verified broker rows for ${date}`,
      };
    }

    if (req.dataset === "broker-stock-flow") {
      // Per-stock broker flow (verified store broker_daily_agg). This is
      // the dataset the Accumulation/Distribution engine consumes. It
      // carries gross buy/sell quantity AND amount per broker per stock;
      // the market-wide broker-summary dataset has no stock symbol and
      // cannot serve per-stock analysis.
      const to = req.to ?? today;
      const expectedLatest = latestTradingDayOnOrBefore(to);
      const days = Math.min(Math.max(req.days ?? 35, 1), 400);
      const from = req.from ?? secToDate(dateToSec(to) - days * 86400);
      const symbol = req.symbol?.toUpperCase();
      const rows = await deps.readBrokerStockFlow(from, to, symbol);
      const list = Array.isArray(rows) ? rows : [];
      const newest = list.length
        ? (list as Array<{ tradeDate?: string }>).reduce(
            (m, r) => (r.tradeDate && r.tradeDate > m ? r.tradeDate : m),
            "",
          ) || null
        : null;
      const isFresh = newest != null && newest >= expectedLatest;
      return {
        ...base,
        ok: list.length > 0,
        data: rows,
        source: "stored:broker_daily_agg",
        dataTimestamp: newest ? dateToSec(newest) * 1000 : null,
        freshness: list.length ? (isFresh ? "fresh" : "stale") : "missing",
        verification: list.length ? "stored" : "none",
        missingFields: [],
        collected: false,
        error: list.length ? null : `no verified per-stock broker rows for ${from}..${to}`,
        notes: [...notes, `window ${from}..${to}${symbol ? ` symbol ${symbol}` : ""}`],
      };
    }

    if (req.dataset === "floorsheet-meta") {
      const date = latestTradingDayOnOrBefore(req.to ?? today);
      const count = await deps.readFloorsheetCount(date);
      return {
        ...base,
        ok: count > 0,
        data: { date, trades: count },
        source: "stored:floorsheet_trades",
        dataTimestamp: count > 0 ? dateToSec(date) * 1000 : null,
        freshness: count > 0 ? "fresh" : "missing",
        verification: count > 0 ? "stored" : "none",
        missingFields: [],
        collected: false,
        error: count > 0 ? null : `no floorsheet trades stored for ${date}`,
      };
    }

    if (req.dataset === "corporate-actions") {
      const symbol = req.symbol?.toUpperCase();
      if (!symbol) return fail("unsupported", "corporate-actions needs symbol");
      const rows = await deps.readCorporateActions(symbol);
      const list = Array.isArray(rows) ? rows : [];
      return {
        ...base,
        ok: true,
        data: rows,
        source: "stored:corporate_actions",
        dataTimestamp: null,
        freshness: "unknown",
        verification: "stored",
        missingFields: [],
        collected: false,
        error: null,
      };
    }

    return fail("unsupported", `unknown dataset: ${(req as GatewayRequest).dataset}`);
  } catch (e) {
    return fail("none", `gateway error: ${errorMessage(e)}`);
  }
}

/** Trading days in [from, to]. Loaded late: date-utils imports the database. */
export async function tradingDaysIn(from: string, to: string): Promise<string[]> {
  const { getTradingDays } = await import("@/lib/date-utils");
  return getTradingDays(from, to);
}

export type { DatasetId };
export type { CandidateRecord };
