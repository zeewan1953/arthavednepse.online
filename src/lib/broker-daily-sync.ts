import "server-only";

import {

  db,

  saveFloorsheetTrades,

  saveBrokerDailyAgg,

  saveDailyOhlcv,

  upsertBrokerDailySummary,

} from "@/lib/db";

import { getNepse } from "@/lib/nepse";

import { fetchMeroLaganiSummary } from "@/lib/merolagani";

import { cleanTrades, cleanBrokerTotals, buildAggs, verifyDayCompleteness, isBrokerTradingDay } from "@/lib/broker-validate";

import type { FloorSheet, FloorSheetItem } from "@rumess/nepse-api";

/**

 * Daily broker sync — the single writer behind the 15:10 NPT schedule.

 *

 * Runs after the market closes (NEPSE closes 15:00 NPT; this runs at 15:10

 * so the final floorsheet is complete). Called from:

 *  - src/instrumentation.ts (local PC timer, checks NPT 15:10 every minute)

 *  - GET /api/cron/broker-sync (Vercel cron 09:25 UTC = 15:10 NPT, or manual)

 *

 * Sources (both public, no login/paywall bypass):

 *  1. NEPSE direct floorsheet (@rumess/nepse-api) — every executed trade with

 *     buyer/seller broker. This is the latest trading day only; there is no

 *     public past-date floorsheet, so history grows one real day at a time.

 *  2. MeroLagani market_summary — per-broker purchase/sell amounts (current

 *     day only; past-date parameters are ignored by the source, verified by

 *     probe, so no past dates are ever fabricated).

 *  3. GitHub dataset zeutonx/NEPSE-Data (ShareSansar daily full-day

 *     floorsheets, published daily) — fills PAST days the first two sources

 *     cannot serve. Used only as a safety net after the live sync so new

 *     days appear even if the 15:10 job ran before a day was published.

 *     See scripts/backfill-floorsheet-history.mjs (same logic, standalone).

 *     Past days already in the DB are never overwritten by this fallback.

 *

 * Accuracy: the two sources are cross-checked per broker (MeroLagani amount

 * vs floorsheet-derived amount for the same date). Mismatches are reported

 * in the result, never silently merged. ShareHub broker endpoints return

 * HTTP 401 (paid licence) — probed, recorded, and NOT bypassed or faked.

 *

 * No duplicates: every write is keyed —

 *  - floorsheet_trades / broker_daily_agg: delete-then-insert per tradeDate

 *    inside saveFloorsheetTrades/saveBrokerDailyAgg (re-run replaces the day)

 *  - merolagani_broker_daily: PRIMARY KEY(tradeDate, brokerCode) upsert

 *  - broker_history.db: PRIMARY KEY upserts / ON CONFLICT DO UPDATE

 * Re-running the sync for the same date overwrites the same rows.

 */

const PAGE_SIZE = 500;

// No artificial page cap: a full NEPSE day is ~62 pages / ~31k trades at

// PAGE_SIZE 500. Capping at 30 pages silently saved half a day (15,000 of

// 30,672 trades) and the amounts then disagreed with MeroLagani.

const MAX_PAGES = 200;

// A completed NEPSE day has thousands of trades. Anything far below this is

// treated as a partial/error response and must NOT overwrite a good day.

const MIN_EXPECTED_TRADES = 500;

// Past-day safety net: public GitHub dataset of ShareSansar full-day

// floorsheets, one gzipped CSV per trading day. Raw URLs are predictable,

// so no GitHub API listing (which rate-limits) is needed.

const GH_RAW_BASE =

  "https://raw.githubusercontent.com/zeutonx/NEPSE-Data/main/data/floorsheet/daily";

const GH_SUMMARY_URL =

  "https://raw.githubusercontent.com/zeutonx/NEPSE-Data/main/data/floorsheet/summary.csv";

let running = false;

export interface BrokerDailySyncResult {

  ok: boolean;

  skipped?: boolean;

  date?: string;

  trades?: number;

  aggRows?: number;

  brokers?: number;

  ohlcvRows?: number;

  historyDb?: { transactions: number; dailySummaries: number; stockActivity: number } | { error: string };

  check?: {

    meroBrokers: number;

    matchedBrokers: number;

    mismatchedBrokers: number;

    maxAmountDiff: number;

  };

  error?: string;

  durationMs?: number;

  /** Past days filled from the GitHub dataset (date: trades). */

  githubBackfill?: Record<string, number>;

}

async function fetchAllTrades(): Promise<FloorSheetItem[]> {

  const nepse = getNepse();

  const timeout = (p: Promise<unknown>, ms: number) =>
    Promise.race([p, new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), ms))]);

  const first = (await timeout(nepse.getFloorSheet({ page: 0, size: PAGE_SIZE }), 15_000)) as FloorSheet;

  const items: FloorSheetItem[] = [...(first.floorsheets?.content ?? [])];

  const pages = Math.min(first.floorsheets?.totalPages ?? 1, MAX_PAGES);

  const rest = Array.from({ length: Math.max(0, pages - 1) }, (_, i) => i + 1);

  for (let i = 0; i < rest.length; i += 4) {

    const batch = rest.slice(i, i + 4);

    const res = await Promise.all(

      batch.map((p) =>

        nepse

          .getFloorSheet({ page: p, size: PAGE_SIZE })

          .then((r) => (r as FloorSheet).floorsheets?.content ?? [])

          .catch(() => [] as FloorSheetItem[]),

      ),

    );

    res.forEach((r) => items.push(...r));

  }

  return items;

}

/** Most common businessDate among the trades = the day this floorsheet belongs to. */

function deriveTradeDate(items: FloorSheetItem[]): string | null {

  const counts = new Map<string, number>();

  for (const t of items) {

    const d = String(t.businessDate ?? "").slice(0, 10);

    if (/^\d{4}-\d{2}-\d{2}$/.test(d)) counts.set(d, (counts.get(d) ?? 0) + 1);

  }

  let best: string | null = null;

  let bestN = 0;

  for (const [d, n] of counts.entries()) {

    if (n > bestN) {

      best = d;

      bestN = n;

    }

  }

  return best;

}

function computeBrokerAgg(date: string, items: FloorSheetItem[]) {

  const map = new Map<string, { buyQty: number; buyAmt: number; sellQty: number; sellAmt: number }>();

  const key = (stock: string, broker: string) => `${stock}::${broker}`;

  for (const t of items) {

    const qty = Number(t.contractQuantity) || 0;

    const amt = Number(t.contractAmount) || 0;

    const buyer = String(t.buyerMemberId);

    const seller = String(t.sellerMemberId);

    const b = map.get(key(t.stockSymbol, buyer)) ?? { buyQty: 0, buyAmt: 0, sellQty: 0, sellAmt: 0 };

    b.buyQty += qty;

    b.buyAmt += amt;

    map.set(key(t.stockSymbol, buyer), b);

    const s = map.get(key(t.stockSymbol, seller)) ?? { buyQty: 0, buyAmt: 0, sellQty: 0, sellAmt: 0 };

    s.sellQty += qty;

    s.sellAmt += amt;

    map.set(key(t.stockSymbol, seller), s);

  }

  return [...map.entries()].map(([k, v]) => {

    const [stockSymbol, brokerId] = k.split("::");

    return {

      tradeDate: date,

      stockSymbol,

      brokerId,

      buyQty: v.buyQty,

      buyAmt: v.buyAmt,

      sellQty: v.sellQty,

      sellAmt: v.sellAmt,

      netQty: v.buyQty - v.sellQty,

      netAmt: v.buyAmt - v.sellAmt,

    };

  });

}

/**

 * Best-effort mirror into data/broker_history.db (the isolated broker DB used

 * by /api/broker-history-db). Local file only — skipped on Vercel, where the

 * filesystem is read-only except /tmp and darisir.db is the source of truth.

 * Never throws: a mirror failure must not fail the main sync.

 */

async function mirrorToBrokerHistoryDb(

  date: string,

  items: FloorSheetItem[],

  aggs: ReturnType<typeof computeBrokerAgg>,

): Promise<BrokerDailySyncResult["historyDb"]> {

  if (process.env.VERCEL === "1") return { error: "skipped on Vercel (read-only fs)" };

  try {

    const fs = await import("node:fs");

    const path = await import("node:path");

    const file = path.join(process.cwd(), "data", "broker_history.db");

    if (!fs.existsSync(file)) return { error: "broker_history.db not found" };

    const Database = (await import("better-sqlite3")).default;

    const hdb = new Database(file);

    try {

      const nowIso = new Date().toISOString();

      const src = "broker-daily-sync (NEPSE floorsheet)";

      const insTx = hdb.prepare(`

        INSERT INTO broker_transactions

          (trade_date, contract_id, symbol, buyer_broker, seller_broker, quantity, rate, amount, source, retrieved_at)

        VALUES (?,?,?,?,?,?,?,?,?,?)

        ON CONFLICT(trade_date, contract_id) DO UPDATE SET

          symbol=excluded.symbol, buyer_broker=excluded.buyer_broker, seller_broker=excluded.seller_broker,

          quantity=excluded.quantity, rate=excluded.rate, amount=excluded.amount,

          source=excluded.source, retrieved_at=excluded.retrieved_at`);

      const insDay = hdb.prepare(`

        INSERT INTO broker_daily_summary

          (broker_code, trade_date, buy_volume, sell_volume, buy_turnover, sell_turnover, net_turnover, transactions, source, retrieved_at)

        VALUES (?,?,?,?,?,?,?,?,?,?)

        ON CONFLICT(broker_code, trade_date) DO UPDATE SET

          buy_volume=excluded.buy_volume, sell_volume=excluded.sell_volume,

          buy_turnover=excluded.buy_turnover, sell_turnover=excluded.sell_turnover,

          net_turnover=excluded.net_turnover, transactions=excluded.transactions,

          source=excluded.source, retrieved_at=excluded.retrieved_at`);

      const insStock = hdb.prepare(`

        INSERT INTO broker_stock_activity

          (broker_code, trade_date, symbol, buy_volume, sell_volume, buy_turnover, sell_turnover, buy_transactions, sell_transactions, source, retrieved_at)

        VALUES (?,?,?,?,?,?,?,?,?,?,?)

        ON CONFLICT(broker_code, trade_date, symbol) DO UPDATE SET

          buy_volume=excluded.buy_volume, sell_volume=excluded.sell_volume,

          buy_turnover=excluded.buy_turnover, sell_turnover=excluded.sell_turnover,

          buy_transactions=excluded.buy_transactions, sell_transactions=excluded.sell_transactions,

          source=excluded.source, retrieved_at=excluded.retrieved_at`);

      // Per-broker totals + per-broker-per-stock from the agg rows, plus

      // transaction counts from the raw trades.

      const perBroker = new Map<string, { buyQty: number; sellQty: number; buyAmt: number; sellAmt: number; txns: number }>();

      for (const t of items) {

        for (const id of [String(t.buyerMemberId), String(t.sellerMemberId)]) {

          const b = perBroker.get(id) ?? { buyQty: 0, sellQty: 0, buyAmt: 0, sellAmt: 0, txns: 0 };

          b.txns += 1;

          perBroker.set(id, b);

        }

      }

      for (const a of aggs) {

        const b = perBroker.get(a.brokerId) ?? { buyQty: 0, sellQty: 0, buyAmt: 0, sellAmt: 0, txns: 0 };

        b.buyQty += a.buyQty;

        b.sellQty += a.sellQty;

        b.buyAmt += a.buyAmt;

        b.sellAmt += a.sellAmt;

        perBroker.set(a.brokerId, b);

      }

      const tx = hdb.transaction(() => {

        for (const t of items) {

          if (t.contractId == null) continue;

          insTx.run(

            date,

            String(t.contractId),

            t.stockSymbol,

            String(t.buyerMemberId ?? ""),

            String(t.sellerMemberId ?? ""),

            Number(t.contractQuantity) || 0,

            Number(t.contractRate) || 0,

            Number(t.contractAmount) || 0,

            src,

            nowIso,

          );

        }

        for (const [code, b] of perBroker.entries()) {

          insDay.run(code, date, b.buyQty, b.sellQty, b.buyAmt, b.sellAmt, b.buyAmt - b.sellAmt, b.txns, src, nowIso);

        }

        for (const a of aggs) {

          insStock.run(

            a.brokerId,

            date,

            a.stockSymbol,

            a.buyQty,

            a.sellQty,

            a.buyAmt,

            a.sellAmt,

            0,

            0,

            src,

            nowIso,

          );

        }

      });

      tx();

      const count = (sql: string) => Number((hdb.prepare(sql).get() as { n: number }).n);

      return {

        transactions: count("SELECT COUNT(*) n FROM broker_transactions"),

        dailySummaries: count("SELECT COUNT(*) n FROM broker_daily_summary"),

        stockActivity: count("SELECT COUNT(*) n FROM broker_stock_activity"),

      };

    } finally {

      hdb.close();

    }

  } catch (e) {

    return { error: (e as Error)?.message ?? "mirror failed" };

  }

}

/**

 * Past-day safety net: fill any missing trading days (up to today) from the

 * public GitHub dataset (ShareSansar full-day floorsheets) so ranges can use

 * older real days instead of only the latest one. Days already in the DB are

 * never overwritten. Every downloaded day is verified against the repo's own

 * summary.csv totals (amount and trade count) before writing; a day that

 * fails is skipped, never half-written.

 *

 * Best-effort + local-only: failures are logged and returned as an empty

 * result, never thrown into the main sync. On Vercel the filesystem is

 * read-only except /tmp, so this is skipped there — the seed/other sync

 * paths own that environment.

 */

async function backfillMissingDaysFromGitHub(): Promise<Record<string, number>> {

  const out: Record<string, number> = {};

  if (process.env.VERCEL === "1") return out;

  try {

    const { gunzipSync } = await import("node:zlib");

    // Expected per-date totals from summary.csv (per-symbol rows, summed).

    const expected = new Map<string, { amount: number; trades: number }>();

    try {

      const r = await fetch(GH_SUMMARY_URL, { signal: AbortSignal.timeout(30000) });

      if (r.ok) {

        const text = await r.text();

        const lines = text.split(/\r?\n/);

        const head = lines[0].split(",");

        const di = head.indexOf("date");

        const ai = head.indexOf("amount");

        const ti = head.indexOf("trades");

        for (const ln of lines.slice(1)) {

          if (!ln.trim()) continue;

          const p = ln.split(",");

          const d = p[di];

          const s = expected.get(d) ?? { amount: 0, trades: 0 };

          s.amount += Number(p[ai]) || 0;

          s.trades += Number(p[ti]) || 0;

          expected.set(d, s);

        }

      }

    } catch {

      /* summary is a verification aid; absence does not block the fill */

    }

    // Days we already have (never overwrite) + candidate window: last 30

    // days up to today. Weekends/holidays simply have no file (404 skip).

    const have = new Set<string>();

    try {

      const r = await db.execute("SELECT DISTINCT tradeDate FROM floorsheet_trades");

      for (const row of r.rows as any[]) have.add(String(row.tradeDate));

    } catch { /* table may be empty on a fresh DB */ }

    const today = new Date().toISOString().slice(0, 10);

    const start = new Date(Date.now() - 30 * 86400e3).toISOString().slice(0, 10);

    const candidates: string[] = [];

    for (let t = new Date(start + "T00:00:00Z"); ; t.setUTCDate(t.getUTCDate() + 1)) {

      const iso = t.toISOString().slice(0, 10);

      if (iso > today) break;

      if (!have.has(iso)) candidates.push(iso);

    }

    if (!candidates.length) return out;

    // Symbol -> name and code -> broker name (display labels only).

    const nameMap = new Map<string, string>();

    try {

      const r = await db.execute("SELECT symbol, name FROM stocks");

      for (const row of r.rows as any[]) nameMap.set(String(row.symbol), String(row.name));

    } catch { /* display only */ }

    const brokerNameMap = new Map<string, string>();

    try {

      const r = await db.execute(

        "SELECT brokerCode, brokerName FROM merolagani_broker_daily WHERE brokerName != ''",

      );

      for (const row of r.rows as any[]) {

        if (!brokerNameMap.has(String(row.brokerCode))) brokerNameMap.set(String(row.brokerCode), String(row.brokerName));

      }

    } catch { /* display only */ }

    for (const date of candidates) {

      const url = `${GH_RAW_BASE}/${date.slice(0, 4)}/floorsheet_${date}.csv.gz`;

      let buf: Buffer;

      try {

        const r = await fetch(url, { signal: AbortSignal.timeout(60000) });

        if (!r.ok) continue; // 404 = weekend/holiday/not published yet

        buf = Buffer.from(await r.arrayBuffer());

      } catch {

        continue;

      }

      let text: string;

      try {

        text = gunzipSync(buf).toString("utf8");

      } catch {

        continue;

      }

      const lines = text.split(/\r?\n/).filter(Boolean);

      if (lines.length < 2) continue;

      const head = lines[0].split(",");

      const ci = Object.fromEntries(head.map((h, i) => [h, i]));

      const trades: Array<{ tradeDate: string; stockSymbol: string; securityName: string; buyerMemberId: string; sellerMemberId: string; contractQuantity: number; contractAmount: number; tradeOrder: number }> = [];

      let sumAmt = 0;

      const rawGh: Array<Parameters<typeof cleanTrades>[1][number]> = [];

      for (let i = 1; i < lines.length; i++) {

        const p = lines[i].split(",");

        const qty = Number(p[ci.quantity]);

        const amt = Number(p[ci.amount]);

        if (p[ci.date] !== date || !p[ci.symbol] || !Number.isFinite(qty) || !Number.isFinite(amt)) continue;

        rawGh.push({

          stockSymbol: p[ci.symbol],

          securityName: nameMap.get(p[ci.symbol]) ?? p[ci.symbol],

          buyerMemberId: p[ci.buyer_broker],

          sellerMemberId: p[ci.seller_broker],

          contractQuantity: qty,

          contractAmount: amt,

        });

      }

      const { trades: cleanGh, dropped: ghDropped } = cleanTrades(date, rawGh);

      if (ghDropped > 0) continue; // a day with invalid rows is skipped whole, never half-written

      cleanGh.forEach((c, i) => {

        trades.push({ ...c, tradeOrder: i });

        sumAmt += c.contractAmount;

      });

      if (trades.length < MIN_EXPECTED_TRADES) continue;

      // Verify against summary.csv totals before writing anything.

      const exp = expected.get(date);

      if (exp) {

        if (Math.abs(exp.amount - sumAmt) >= 1 || Math.abs(exp.trades - trades.length) > 0) continue;

      }

      await saveFloorsheetTrades(date, trades);

      const aggMap = new Map<string, { buyQty: number; buyAmt: number; sellQty: number; sellAmt: number }>();

      const perBroker = new Map<string, { buyAmt: number; sellAmt: number }>();

      for (const t of trades) {

        for (const [broker, side] of [[t.buyerMemberId, "buy"], [t.sellerMemberId, "sell"]] as const) {

          const k = `${t.stockSymbol}::${broker}`;

          const a = aggMap.get(k) ?? { buyQty: 0, buyAmt: 0, sellQty: 0, sellAmt: 0 };

          if (side === "buy") { a.buyQty += t.contractQuantity; a.buyAmt += t.contractAmount; }

          else { a.sellQty += t.contractQuantity; a.sellAmt += t.contractAmount; }

          aggMap.set(k, a);

          const b = perBroker.get(broker) ?? { buyAmt: 0, sellAmt: 0 };

          if (side === "buy") b.buyAmt += t.contractAmount; else b.sellAmt += t.contractAmount;

          perBroker.set(broker, b);

        }

      }

      const aggs = [...aggMap.entries()].map(([k, a]) => {

        const [stockSymbol, brokerId] = k.split("::");

        return {

          tradeDate: date,

          stockSymbol,

          brokerId,

          buyQty: a.buyQty,

          buyAmt: a.buyAmt,

          sellQty: a.sellQty,

          sellAmt: a.sellAmt,

          netQty: a.buyQty - a.sellQty,

          netAmt: a.buyAmt - a.sellAmt,

        };

      });

      await saveBrokerDailyAgg(date, aggs);

      await upsertBrokerDailySummary(

        date,

        [...perBroker.entries()].map(([code, b]) => ({

          brokerCode: code,

          brokerName: brokerNameMap.get(code) ?? "",

          purchaseAmt: b.buyAmt,

          sellAmt: b.sellAmt,

          netAmt: b.buyAmt - b.sellAmt,

          totalAmt: b.buyAmt + b.sellAmt,

        })),

      );

      out[date] = trades.length;

    }

  } catch (e) {

    console.log("[broker-daily-sync] GitHub past-day fill failed (non-fatal):", (e as Error)?.message);

  }

  return out;

}

/**

 * One daily broker sync. Safe to call concurrently — overlapping calls

 * return { skipped: true }. Re-running for the same date replaces that

 * date's rows (upsert), so the 15:10 job can safely be retried.

 */

export async function syncBrokerDailyOnce(reason = "cron"): Promise<BrokerDailySyncResult> {

  if (running) return { ok: false, skipped: true };

  running = true;

  const started = Date.now();

  try {

    // 1) NEPSE floorsheet (latest trading day) → floorsheet_trades + broker_daily_agg
    let allItems: FloorSheetItem[] = [];
    try {
      allItems = await fetchAllTrades();
    } catch (err) {
      // NEPSE may be unreachable; log and return so the cron doesn't crash.
      // MeroLagani broker amounts are fetched separately when NEPSE is up.
      return { ok: false, error: `NEPSE floorsheet unreachable: ${err instanceof Error ? err.message : String(err)}`, durationMs: Date.now() - started };
    }

    const date = deriveTradeDate(allItems);

    if (!date) {

      return { ok: false, error: "NEPSE floorsheet returned no dated trades", durationMs: Date.now() - started };

    }

    const items = allItems.filter((t) => String(t.businessDate ?? "").slice(0, 10) === date);

    if (items.length < MIN_EXPECTED_TRADES) {

      return {

        ok: false,

        date,

        error: `Only ${items.length} trades for ${date} (expected >= ${MIN_EXPECTED_TRADES}); refusing to overwrite a complete day with a partial response`,

        durationMs: Date.now() - started,

      };

    }

    if (!isBrokerTradingDay(date)) {

      return { ok: false, date, error: `${date} is not a NEPSE trading day; refusing to save`, durationMs: Date.now() - started };

    }

    // Validation gate: every trade checked (valid brokers/symbol,

    // qty>0, amt>0, amt==qty*rate when rate known) and exact duplicates

    // dropped BEFORE anything is written. A partial/invalid fetch can

    // never overwrite a good day.

    const { trades: clean, dropped } = cleanTrades(

      date,

      items.map((t) => ({

        stockSymbol: t.stockSymbol,

        securityName: t.securityName,

        buyerMemberId: t.buyerMemberId,

        sellerMemberId: t.sellerMemberId,

        contractQuantity: t.contractQuantity,

        contractAmount: t.contractAmount,

        contractRate: (t as { contractRate?: unknown }).contractRate,

        contractId: (t as { contractId?: unknown }).contractId,

      })),

    );

    const gate = verifyDayCompleteness(clean, MIN_EXPECTED_TRADES);

    if (!gate.ok) {

      return { ok: false, date, error: `Validation failed for ${date}: ${gate.reason} (${dropped} invalid/duplicate dropped); keeping existing day`, durationMs: Date.now() - started };

    }

    const trades = clean.map((t, i) => ({ ...t, tradeOrder: i }));

    await saveFloorsheetTrades(date, trades);

    const aggs = buildAggs(date, clean);

    await saveBrokerDailyAgg(date, aggs);

    // Fresh broker-flow cache for this date would be stale — drop it best-effort.

    try {

      await db.batch(

        ["flow", "performance", "stockwise", "brokerwise"].map((section) => ({

          sql: "DELETE FROM broker_flow_cache WHERE date = ? AND section = ?",

          args: [date, section],

        })),

        "write",

      );

    } catch {

      /* cache table may not exist yet */

    }

    // 2) MeroLagani broker amounts (current day) → merolagani_broker_daily,

    //    cross-checked against the floorsheet-derived amounts for `date`.

    let brokerRows = 0;

    let ohlcvRows = 0;

    let check: BrokerDailySyncResult["check"];

    const mero = await fetchMeroLaganiSummary().catch(() => null);

    if (mero) {

      const brokerDateRaw = String(mero.broker?.date ?? "").split(" ")[0].replace(/\//g, "-");

      const brokerDate = /^\d{4}-\d{2}-\d{2}$/.test(brokerDateRaw) ? brokerDateRaw : date;

      const { rows: brokers } = cleanBrokerTotals(

        (mero.broker?.detail ?? []).map((b) => ({

          brokerCode: b?.b,

          brokerName: b?.n,

          purchaseAmt: b?.p,

          sellAmt: b?.s,

          totalAmt: b?.t,

        })),

      );

      if (brokers.length && brokerDate === date) {

        brokerRows = await upsertBrokerDailySummary(brokerDate, brokers);

        // Cross-check: floorsheet-derived buy/sell amounts per broker vs MeroLagani.

        const fsByBroker = new Map<string, { buyAmt: number; sellAmt: number }>();

        for (const a of aggs) {

          const cur = fsByBroker.get(a.brokerId) ?? { buyAmt: 0, sellAmt: 0 };

          cur.buyAmt += a.buyAmt;

          cur.sellAmt += a.sellAmt;

          fsByBroker.set(a.brokerId, cur);

        }

        let matched = 0;

        let mismatched = 0;

        let maxDiff = 0;

        for (const b of brokers) {

          const fs = fsByBroker.get(b.brokerCode);

          if (!fs) continue;

          const diff = Math.max(Math.abs(fs.buyAmt - b.purchaseAmt), Math.abs(fs.sellAmt - b.sellAmt));

          maxDiff = Math.max(maxDiff, diff);

          if (diff <= 1) matched++;

          else mismatched++;

        }

        check = { meroBrokers: brokers.length, matchedBrokers: matched, mismatchedBrokers: mismatched, maxAmountDiff: Math.round(maxDiff * 100) / 100 };

      }

      if (mero.turnover?.detail?.length) {

        const ohlcv = mero.turnover.detail

          .filter((s) => s.lp > 0)

          .map((s) => ({

            symbol: s.s,

            open: s.op ?? 0,

            high: s.h ?? 0,

            low: s.l ?? 0,

            close: s.lp ?? 0,

            volume: s.q ?? 0,

            value: s.t ?? 0,

          }));

        if (ohlcv.length) {

          await saveDailyOhlcv(date, ohlcv);

          ohlcvRows = ohlcv.length;

        }

      }

    }

    // 3) Mirror into broker_history.db (best-effort, local only).

    const historyDb = await mirrorToBrokerHistoryDb(date, items, aggs);

    // 4) Safety net: fill any still-missing past days from the public GitHub

    //    dataset (local only, verified, never overwrites existing days).

    const githubBackfill = await backfillMissingDaysFromGitHub();

    try {

      await db.execute({

        sql: `INSERT INTO sync_logs(ts, attempt, phase, status, detail, duration_ms, broker_date, broker_count, floorsheet_date, floorsheet_trades)

              VALUES (?, 0, 'broker-daily-sync', ?, ?, ?, ?, ?, ?, ?)`,

        args: [

          Date.now(),

          "success",

          `broker-daily-sync ${reason}: ${items.length} trades, ${aggs.length} agg rows, ${brokerRows} mero brokers, ${date}` +

            (check ? `, check matched ${check.matchedBrokers}/${check.meroBrokers}` : ""),

          Date.now() - started,

          date,

          brokerRows,

          date,

          items.length,

        ],

      });

    } catch {

      /* logging must never break the sync */

    }

    return {

      ok: true,

      date,

      trades: items.length,

      aggRows: aggs.length,

      brokers: brokerRows,

      ohlcvRows,

      historyDb,

      check,

      githubBackfill,

      durationMs: Date.now() - started,

    };

  } catch (e) {

    return { ok: false, error: (e as Error)?.message ?? "unknown error", durationMs: Date.now() - started };

  } finally {

    running = false;

  }

}
