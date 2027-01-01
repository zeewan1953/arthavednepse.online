import "server-only";

import { createHash } from "node:crypto";

import { fetchMeroLaganiSummary, calcMeroPercent, type MeroMarketSummary } from "@/lib/merolagani";

import { buildCheckedDailyBars, fetchNepseIndices, pricesAgree, checkBar } from "@/lib/dual-source";

import { upsertDailyBars } from "@/lib/charting/store";

import {

  db,

  saveLiveSnapshot,

  saveStocks,

  saveDailyOhlcv,

  saveDailyIndex,

  upsertBrokerDailySummary,

  saveIntradayCandles,

  saveIntradayCandlesBatch,

  isRealSessionMinute,

  getBrokerDailyHash,

  computeHash,

  type IntradayCandle,

  type IndexDailyInput,

} from "@/lib/db";

import { isNepseTradingDay } from "@/lib/charting/calendar";
import { normalizeIndexKey } from "@/lib/charting/intraday-integrity";
import { getIndexFirstOpens, repairIndexDailyOpens } from "@/lib/db";
import { perfMark, perfLog } from "@/lib/telemetry/timing";
import { upsertMarketLive } from "@/lib/db";
import { marketWriteHappened } from "@/lib/gateway/notify";
import { fetchNepseInsights, nepseInsightsToLiveRows, nepseInsightsTotals } from "@/lib/nepseinsights";

/**

 * Background live sync — runs inside the app server while the market is open.

 *

 * Why this exists: the /api/live request path used to fetch MeroLagani itself.

 * With many tabs/users that meant many upstream fetches and many DB writes.

 * Now ONE server-side tick every 30 seconds does the fetch and writes to the

 * D: databases. Browser requests only read the database (see /api/live).

 *

 * No duplicates, by construction:

 *  - stocks / live_ohlc: PRIMARY KEY(symbol) upsert.

 *  - stock_daily_ohlcv: PRIMARY KEY(tradeDate, symbol) upsert.

 *  - merolagani_broker_daily: PRIMARY KEY(tradeDate, brokerCode) upsert, and a

 *    hash check skips the write entirely when nothing changed.

 *  - intraday_candles: PRIMARY KEY(symbol, ts) upsert, one key per minute.

 * Same data arriving twice simply overwrites the same row. Nothing is ever

 * appended twice.

 *

 * No lag/hang: the tick is a single fetch + a few batched writes. If a tick is

 * still running when the next one is due, it is skipped (never queued), so

 * ticks can never pile up. Failures are logged to error_logs and the next tick

 * retries; a failed tick never blocks page rendering.

 *

 * Dual-source accuracy (user requirement: NEPSE direct API + ShareHub API,

 * analyse and verify, then keep only checked data):

 *  - buildCheckedDailyBars() (dual-source.ts) merges the live board with the

 *    direct NEPSE board and the ShareHub latest row for the same date.

 *    Every bar must pass hard OHLCV checks; disagreements between sources

 *    are logged and the live value is kept. Rejected bars never reach the DB.

 *  - ShareHub verification (one page-1 request per traded symbol, max 6 at

 *    a time) runs at most once every 10 minutes, not every 30 seconds, so

 *    the page and the source are never loaded down. Manual calls always verify.

 *  - The NEPSE index and sub-indices come from the direct NEPSE API every tick.

 */

const NPT = "Asia/Kathmandu";

function nptDate(d = new Date()): string {

  return d.toLocaleDateString("en-CA", { timeZone: NPT });

}

function normalizeDate(raw: string | undefined, fallback: string): string {

  if (!raw) return fallback;

  const head = raw.split(" ")[0].replace(/\//g, "-");

  return /^\d{4}-\d{2}-\d{2}$/.test(head) ? head : fallback;

}

/** Stable hash of the parts that matter for change detection. */

function stableHash(value: unknown): string {

  const stable = (v: unknown): unknown => {

    if (Array.isArray(v)) return v.map(stable);

    if (v && typeof v === "object") {

      return Object.keys(v as Record<string, unknown>)

        .sort()

        .reduce<Record<string, unknown>>((acc, k) => {

          acc[k] = stable((v as Record<string, unknown>)[k]);

          return acc;

        }, {});

    }

    return v;

  };

  return createHash("sha256").update(JSON.stringify(stable(value))).digest("hex");

}



// In-memory copy of the last good payload hash + rows. /api/live reads the DB,

// this is only for change detection and status reporting.

const initialLiveState = {

  lastRunAt: 0,

  lastSuccessAt: 0,

  lastHash: "",

  lastStatus: "idle" as string,

  lastError: null as string | null,

  lastStocks: 0,

  lastBrokers: 0,

  runs: 0,

  writes: 0,

  skips: 0,

  // Accuracy verification summary (dual-source). Updated on every verified tick.

  lastVerifyAt: 0,

  lastAccumulateAt: 0,

  verifyShareHubChecked: 0,

  verifyMatchedClose: 0,

  verifyMatchedQty: 0,

  verifyNepseLiveSymbols: 0,

  verifyNepseMatchedClose: 0,

  rejectedCount: 0,

  rejectedSample: [] as Array<{ symbol: string; issue: string }>,

  disagreementCount: 0,

  disagreementSample: [] as Array<{ symbol: string; issue: string }>,

  indexRows: 0,

  chartRows: 0,

  intradayCandles: 0,

  intradaySymbols: 0,

  lastIndex: null as { current: number; change: number; changePct: number; high: number; low: number; prevClose: number } | null,

};

const syncLock=globalThis as typeof globalThis & {__nepseSyncRunning?:boolean;__nepseLiveState?:typeof initialLiveState};
const state=syncLock.__nepseLiveState??=initialLiveState;

// Index open per index symbol, kept for the whole process: the index feed has
// no open field, so the day's first stored minute is the open. A missing value
// writes 0 and the stored row keeps its known open (see saveDailyIndex).
const lastIndexOpen = new Map<string, number>();
let repairedOpenDate = "";

export type LiveSyncStatus = typeof state & { running: boolean };

export function getLiveSyncStatus(): LiveSyncStatus {

  return { ...state, running:!!syncLock.__nepseSyncRunning };

}

// Persistent hash: survives a server restart, so the first tick after a

// restart also knows "nothing changed" instead of rewriting everything.

async function loadStoredHash(): Promise<string> {

  try {

    await db.execute(`

      CREATE TABLE IF NOT EXISTS live_sync_state (

        k TEXT PRIMARY KEY, v TEXT NOT NULL, updated_at INTEGER NOT NULL

      )

    `);

    const r = await db.execute({ sql: "SELECT v FROM live_sync_state WHERE k = 'payloadHash'", args: [] });

    return r.rows.length ? String(r.rows[0].v) : "";

  } catch {

    return "";

  }

}

async function storeHash(hash: string): Promise<void> {

  try {

    await db.execute({

      sql: `INSERT INTO live_sync_state(k, v, updated_at) VALUES('payloadHash', ?, ?)

            ON CONFLICT(k) DO UPDATE SET v=excluded.v, updated_at=excluded.updated_at`,

      args: [hash, Date.now()],

    });

  } catch {

    /* in-memory hash still protects this process */

  }

}

async function logSync(status: string, detail: string, durationMs: number, error?: string): Promise<void> {

  try {

    await db.execute({

      sql: `INSERT INTO sync_logs(ts, attempt, phase, status, detail, duration_ms, error)

            VALUES (?, 0, 'live-sync', ?, ?, ?, ?)`,

      args: [Date.now(), status, detail, durationMs, error ?? null],

    });

  } catch {

    /* logging must never break the tick */

  }

}

/**

 * One sync tick. Safe to call concurrently — overlapping calls return

 * { skipped: true } immediately.

 */

export async function syncLiveOnce(reason = "timer"): Promise<{

  skipped?: boolean;

  changed?: boolean;

  stocks?: number;

  brokers?: number;

  indexRows?: number;

  chartRows?: number;

  date?: string;

  durationMs?: number;

  error?: string;

  rejected?: number;

  disagreements?: number;

  verify?: {

    sharehubChecked: number;

    matchedClose: number;

    matchedQty: number;

    nepseLiveSymbols: number;

    nepseMatchedClose: number;

  };

}> {

  if (syncLock.__nepseSyncRunning) {

    state.skips++;

    return { skipped: true };

  }

  // Market-closed guard: on a closed day (Sat/Sun/holiday) or outside the

  // session no tick runs at all, so nothing is fetched, written or changed.

  // Manual calls (cron button) still run, but every write below is already

  // refused for non-session minutes by saveIntradayCandles(Batch).

  const nowSec = Math.floor(Date.now() / 1000);

  if (reason === "timer" && (!isNepseTradingDay(nptDate()) || !isRealSessionMinute(nowSec))) {

    state.lastStatus = "market_closed";

    state.lastError = null;

    state.runs++;

    return { skipped: true };

  }

  syncLock.__nepseSyncRunning = true;

    const started = Date.now();
  const done = perfMark("live-sync");
  state.lastRunAt = started;

  try {

    // Dual-source merge: live board + direct NEPSE board + ShareHub latest row.

    // ShareHub check runs at most once per 10 minutes on timer ticks (manual = always),

    // so the whole-board check never slows the 30-second tick or the source.

    const manual = reason === "manual" || reason === "live-route-cold";

    const shareHubDue = manual || Date.now() - state.lastVerifyAt > 10 * 60_000;

    // Verification is a rotating 20-symbol window on timer ticks (fast); a
    // manual run checks the whole board.
    const merged = await buildCheckedDailyBars({
      verifyWithShareHub: shareHubDue,
      verifyWithNepseLive: true,
      shareHubSample: manual ? 0 : 20,
    });

    // Failover: when MeroLagani is empty the merge returns a board built from
    // the NEPSE direct feed. The rest of this tick then works unchanged.
    const mero: MeroMarketSummary | null = merged.mero ?? merged.fallbackSummary;

    if (!mero?.stock?.detail?.length) {

      state.lastStatus = "error";

      state.lastError = "MeroLagani and NEPSE direct both returned no stock data";

      await logSync("error", state.lastError, Date.now() - started, state.lastError);

      return { error: state.lastError, durationMs: Date.now() - started };

    }

    if (shareHubDue) state.lastVerifyAt = Date.now();

    state.verifyShareHubChecked = merged.stats.sharehubChecked || state.verifyShareHubChecked;

    if (merged.stats.sharehubChecked) state.verifyMatchedClose = merged.stats.sharehubMatchedClose;

    if (merged.stats.sharehubChecked) state.verifyMatchedQty = merged.stats.sharehubMatchedQty;

    state.verifyNepseLiveSymbols = merged.stats.nepseLiveSymbols;

    state.verifyNepseMatchedClose = merged.stats.nepseMatchedClose;

    state.rejectedCount = merged.rejected.length;

    state.rejectedSample = merged.rejected.slice(0, 8);

    state.disagreementCount = merged.disagreements.length;

    state.disagreementSample = merged.disagreements.slice(0, 8);

    const tradeDate = normalizeDate(mero.stock.date ?? mero.overall?.d, nptDate());

    const turnoverBySymbol = new Map((mero.turnover?.detail ?? []).map((t) => [t.s, t]));

    // Index values are fetched BEFORE the hash check, and included in the hash.

    // So a new index value is never skipped just because stock prices did not move.

    let indexRowsForHash: IndexDailyInput[] = [];

    // Primary: NEPSE direct API. Fallback: ShareHub live index candles (real
    // traded minutes) when the direct API is slow or unavailable, so the HUD
    // and pipeline still get a live, changing NEPSE value.
    try {

      let mainRow: { current: number; high: number; low: number; prevClose: number; change: number; perChange: number } | null = null;
      let subRows: Array<{ name: string; current: number; high: number; low: number; prevClose: number; change: number; perChange: number }> = [];

      try {
        const idx = await fetchNepseIndices();
        if (idx.main && idx.main.current > 0) {
          mainRow = { current: idx.main.current, high: idx.main.high, low: idx.main.low, prevClose: idx.main.prevClose, change: idx.main.change, perChange: idx.main.perChange };
          subRows = idx.subs.map((s) => ({ name: s.name, current: s.current, high: s.high, low: s.low, prevClose: s.prevClose, change: s.change, perChange: s.perChange }));
          // Cross-source validation: compare NEPSE direct with ShareHub.
          // Do NOT blindly prefer either source. Use validation rules:
          // - If both sources agree within 0.5%, keep NEPSE direct (primary).
          // - If they disagree by > 0.5%, log a warning for investigation.
          // - Only prefer ShareHub if NEPSE direct fails hard validation
          //   (non-finite, zero, or negative value).
          if (shareHubDue) {
            try {
              const { fetchShareHubIndexCandles } = await import("@/lib/dual-source");
              const candles = await fetchShareHubIndexCandles("NEPSE").catch(() => []);
              if (candles.length) {
                const shClose = candles[candles.length - 1].close;
                const diff = Math.abs(shClose - mainRow.current) / mainRow.current;
                if (diff > 0.005) {
                  console.warn(`[live-sync] NEPSE direct (${mainRow.current}) vs ShareHub (${shClose}) differ by ${(diff * 100).toFixed(2)}%`);
                  // Keep NEPSE direct as primary. Do not blindly replace.
                  // The disagreement is logged for investigation.
                }
              }
            } catch { /* cross-check is best-effort */ }
          }
        }
      } catch { /* fall through to ShareHub */ }

      if (!mainRow) {
        // ShareHub fallback: last close of today's 1-min candles.
        const { fetchShareHubIndexCandles } = await import("@/lib/dual-source");
        const candles = await fetchShareHubIndexCandles("NEPSE").catch(() => []);
        if (candles.length) {
          const last = candles[candles.length - 1];
          const high = Math.max(...candles.map((c) => c.high));
          const low = Math.min(...candles.map((c) => c.low));
          // prev close from DB if available, else first candle open
          let prevClose = candles[0].open;
          try {
            const { getIndexDaily } = await import("@/lib/db");
            const rows = await getIndexDaily("NEPSE Index", 2);
            if (rows.length) prevClose = rows[rows.length - 1].close;
          } catch { /* keep */ }
          const change = last.close - prevClose;
          const perChange = prevClose ? (change / prevClose) * 100 : 0;
          mainRow = { current: last.close, high, low, prevClose, change, perChange };
        }
      }

      // Real opens for today's index bars. One read for every index, plus a
      // one-time repair of older rows stored with open = 0.
      const openByIndex = await getIndexFirstOpens(tradeDate).catch(() => new Map<string, number>());
      if (repairedOpenDate !== tradeDate) {
        repairedOpenDate = tradeDate;
        void repairIndexDailyOpens().catch(() => 0);
      }
      const openFor = (name: string): number => {
        const key = normalizeIndexKey(name);
        const fromMinute = openByIndex.get(key);
        if (fromMinute && fromMinute > 0) { lastIndexOpen.set(key, fromMinute); return fromMinute; }
        const kept = lastIndexOpen.get(key) ?? 0;
        return kept > 0 ? kept : 0;
      };
      const mk = (name: string, c: number, h: number, l: number, prev: number, chg: number, pct: number): IndexDailyInput | null => {

        if (!name || !(c > 0)) return null;

        if (checkBar(name, { open: c, high: h || c, low: l || c, close: c, volume: 0 }).length) return null;

        return { indexName: name, open: openFor(name), high: h || c, low: l || c, close: c, change: chg, perChange: pct || (prev ? (chg / prev) * 100 : 0), volume: 0 };

      };

      // Share volume total from NepseInsights (same source as price_live).
      // The index volume bar now shows real traded shares, not turnover.
      let indexShareVolume = 0;
      try {
        const niTotals = await fetchNepseInsights().then((ni) => (ni ? nepseInsightsTotals(ni) : null)).catch(() => null);
        if (niTotals && niTotals.volume > 0) indexShareVolume = niTotals.volume;
      } catch { /* keep 0 when the source is unavailable */ }

      if (mainRow) {
      const r = mk("NEPSE Index", mainRow.current, mainRow.high, mainRow.low, mainRow.prevClose, mainRow.change, mainRow.perChange);
      if (r) { r.volume = indexShareVolume; indexRowsForHash.push(r); }
      state.lastIndex = {
        current: mainRow.current,
        change: mainRow.change,
        changePct: mainRow.perChange,
        high: mainRow.high,
        low: mainRow.low,
        prevClose: mainRow.prevClose,
      };
    }

      for (const s of subRows) { const r = mk(s.name, s.current, s.high, s.low, s.prevClose, s.change, s.perChange); if (r) indexRowsForHash.push(r); }

    } catch { /* no index this tick; stock write still proceeds */ }

    // Hash only the fields we persist, the CHECKED bars, and the index rows.

    // If every source sends the same data again, the hash matches and we skip.

    const payload = {

      date: tradeDate,

      mt: mero.mt,

      stockBoard: mero.stock.detail.map((b)=>[b.s,b.lp,b.q]),
      checked: merged.bars.map((b) => [b.symbol, b.open, b.high, b.low, b.close, b.volume]),

      rejected: merged.rejected.map((r) => r.symbol),

      index: indexRowsForHash.map((r) => [r.indexName, r.close, r.change, r.perChange]),

      broker: (mero.broker?.detail ?? []).map((b) => [b.b, b.p, b.s, b.t]),

    };

    const hash = stableHash(payload);

    if (!state.lastHash) state.lastHash = await loadStoredHash();

    // Accumulate today's real intraday graph ticks for every symbol.

    // This must run even when the daily payload is unchanged (quiet tick):

    // the graph grows minute by minute while prices barely move, and the

    // hash only covers daily bars. Skipping here would lose real minutes.

    const runAccumulate = async () => {

      if (Date.now() - state.lastAccumulateAt < 60_000) return;

      state.lastAccumulateAt = Date.now();

      try {

        const { accumulateTodayIntraday } = await import("@/lib/charting/intraday-accumulate");

        const acc = await accumulateTodayIntraday();

        state.intradayCandles = acc.candles + acc.indexCandles;

        state.intradaySymbols = acc.symbols + acc.indexSymbols;

      } catch { /* accumulation is best-effort */ }

    };

    if (hash === state.lastHash) {

      await runAccumulate();

      state.lastStatus = "unchanged";

      state.lastError = null;

      state.lastSuccessAt = Date.now();

            state.runs++;
      perfLog("live-sync.unchanged", done(), { durationMs: Date.now() - started });
      return { changed: false, stocks: state.lastStocks, brokers: state.lastBrokers, date: tradeDate, durationMs: Date.now() - started };

    }

    const activeStocks = mero.stock.detail.filter((s) => s.lp > 0 && s.q > 0);

    // 1) Live snapshot (one row per symbol) + search table.

    await saveLiveSnapshot(

      mero.stock.detail.map((s) => {

        const t = turnoverBySymbol.get(s.s);

        return {

          symbol: s.s,

          openPrice: t?.op ?? 0,

          highPrice: t?.h ?? 0,

          lowPrice: t?.l ?? 0,

          averageTradedPrice: t?.lp ?? 0,

        };

      }),

    );

    await saveStocks(

      mero.stock.detail.map((s) => ({

        symbol: s.s,

        name: s.s,

        lastTradedPrice: s.lp,

        percentageChange: calcMeroPercent(s),

        totalTradeQuantity: s.q,

      })),

    );

    // 1b) The same board in the shared live table, tagged with its source,
    //     so the gateway can serve a MeroLagani channel and a unified
    //     channel from one table. Upsert on (symbol, source): no duplicates.
    try {
      await upsertMarketLive(
        "merolagani",
        mero.stock.detail.map((s) => {
          const t = turnoverBySymbol.get(s.s);
          return {
            symbol: s.s,
            ltp: s.lp,
            pct: calcMeroPercent(s),
            volume: s.q,
            value: t?.t ?? null,
            open: t?.op ?? null,
            high: t?.h ?? null,
            low: t?.l ?? null,
            tradeDate,
          };
        }),
        tradeDate,
      );
      marketWriteHappened("merolagani");
    } catch { /* the stocks and live_ohlc tables already hold the board */ }

    // 1c) NepseInsights live board (new source: price_live + price_log joined
    //     in one place). Stored in the same market_live table as its own
    //     source, so every consumer reads one database instead of separate files.
    try {
      const ni = await fetchNepseInsights();
      if (ni && ni.length) {
        const niRows = nepseInsightsToLiveRows(ni);
        await upsertMarketLive(
          "nepseinsights",
          niRows.map((r) => ({
            symbol: r.symbol,
            ltp: r.ltp,
            pct: r.changePct,
            volume: r.volume,
            value: r.turnover,
            open: r.open,
            high: r.high,
            low: r.low,
            tradeDate,
          })),
          tradeDate,
        );
        marketWriteHappened("nepseinsights");
      }
    } catch { /* new source is best-effort and never blocks the sync */ }
    // 2) Today's daily OHLCV — ONLY the checked bars from the dual-source merge.

    //    Bad bars were dropped in buildCheckedDailyBars and are reported above.

    let stockRows = 0;

    const checkedBySymbol = new Map(merged.bars.map((b) => [b.symbol, b]));

    if (merged.bars.length) {

      await saveDailyOhlcv(

        tradeDate,

        merged.bars.map((b) => ({

          symbol: b.symbol,

          open: b.open,

          high: b.high,

          low: b.low,

          close: b.close,

          volume: b.volume,

          value: b.turnover,

        })),

      );

      stockRows = merged.bars.length;

    }

    // 2b) The same checked bars into the chart database, so the chart and

    // every analysis page see the same day. Upsert on (symbol, trade_date):

    // repeated ticks update the same row, never duplicate. Best-effort — a

    // chart write failure must not break the normal sync above.

    let chartRows = 0;

    if (merged.bars.length) {

      try {

        chartRows = await upsertDailyBars(

          merged.bars.map((b) => ({

            symbol: b.symbol,

            tradeDate,

            open: b.open,

            high: b.high,

            low: b.low,

            close: b.close,

            prevClose: null,

            volume: b.volume,

            turnover: b.turnover,

            trades: null,

            source: `dual-source:${b.source}`,

            status: "ok" as const,

          })),

        );

      } catch { /* chart write is best-effort */ }

    }

    state.chartRows = chartRows;

    // 2c) Save the index rows fetched above (already checked, already in the hash).

    let indexRowsSaved = 0;

    if (indexRowsForHash.length) {

      try { indexRowsSaved = await saveDailyIndex(tradeDate, indexRowsForHash); } catch { /* stock write already done */ }

    }

    state.indexRows = indexRowsSaved;

    void checkedBySymbol;

    void pricesAgree;

    // 3b) Accumulate today's REAL intraday ticks for every symbol + index

    //     (see runAccumulate above; unchanged ticks go through the same path).

    await runAccumulate();

    // 4) Broker daily summary — hash-checked so repeats cost nothing.

    let brokerRows = 0;

    const brokerDetail = mero.broker?.detail ?? [];

    if (brokerDetail.length) {

      const brokerDate = normalizeDate(mero.broker.date ?? tradeDate, tradeDate);

      const brokers = brokerDetail

        .map((b) => {

          const code = b?.b != null ? String(b.b).trim() : "";

          const p = Number(b?.p);

          const s = Number(b?.s);

          if (!code || !Number.isFinite(p) || !Number.isFinite(s)) return null;

          return {

            brokerCode: code,

            brokerName: b?.n ? String(b.n) : "",

            purchaseAmt: p,

            sellAmt: s,

            netAmt: p - s,

            totalAmt: Number.isFinite(Number(b?.t)) ? Number(b.t) : p + s,

          };

        })

        .filter(Boolean) as Array<{

        brokerCode: string; brokerName: string; purchaseAmt: number; sellAmt: number; netAmt: number; totalAmt: number;

      }>;

      if (brokers.length) {

        const newHash = computeHash(brokers);

        const existingHash = await getBrokerDailyHash(brokerDate).catch(() => null);

        if (existingHash !== newHash) {

          brokerRows = await upsertBrokerDailySummary(brokerDate, brokers);

        }

      }

    }

    state.lastHash = hash;

    await storeHash(hash);

    state.lastStatus = "ok";

    state.lastError = null;

    state.lastSuccessAt = Date.now();

    state.lastStocks = stockRows;

    state.lastBrokers = brokerRows;

    state.runs++;

    state.writes++;

        const durationMs = Date.now() - started;
    perfLog("live-sync.changed", done(), { stocks: stockRows, durationMs });
    const detail =
      `live-sync ${reason}: ${stockRows} checked stocks (rejected ${merged.rejected.length}, ` +

      `disagree ${merged.disagreements.length}), ${brokerRows} brokers, ${indexRowsSaved} index rows, ${chartRows} chart rows, ` +

      `sharehub ${merged.stats.sharehubMatchedClose}/${merged.stats.sharehubChecked} close pulled, ` +

      `nepse-direct live ${merged.stats.nepseLiveSymbols} symbols, ${tradeDate}`;

    await logSync("success", detail, durationMs);

    return {

      changed: true,

      stocks: stockRows,

      brokers: brokerRows,

      indexRows: indexRowsSaved,

      chartRows,

      date: tradeDate,

      durationMs,

      rejected: merged.rejected.length,

      disagreements: merged.disagreements.length,

      verify: {

        sharehubChecked: merged.stats.sharehubChecked,

        matchedClose: merged.stats.sharehubMatchedClose,

        matchedQty: merged.stats.sharehubMatchedQty,

        nepseLiveSymbols: merged.stats.nepseLiveSymbols,

        nepseMatchedClose: merged.stats.nepseMatchedClose,

      },

    };

  } catch (e) {

    state.lastStatus = "error";

    state.lastError = (e as Error)?.message ?? "unknown error";

        const durationMs = Date.now() - started;
    perfLog("live-sync.error", done(), { error: state.lastError, durationMs });
    await logSync("error", `live-sync ${reason} failed`, durationMs, state.lastError);
    return { error: state.lastError, durationMs };

  } finally {

    syncLock.__nepseSyncRunning = false;

  }

}
