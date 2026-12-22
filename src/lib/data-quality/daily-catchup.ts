import "server-only";

import { writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { upsertDailyBars, queryRows, getProviderId, type DailyBarRow } from "@/lib/charting/store";
import { validateDailyBar } from "@/lib/charting/validate";
import { isNepseTradingDay } from "@/lib/charting/calendar";
import { getNepse, getPriceHistoryById, resolveSecurityId, safeNepseCall } from "@/lib/nepse";
import { db } from "@/lib/db";
import { CANONICAL_BENCHMARK } from "@/lib/gateway/benchmark";

/**
 * Daily catch-up engine.
 *
 * Goal: every real NEPSE session is present in the chart store for the
 * benchmark and for the stocks that traded, without inventing anything.
 *
 * What it does, in order:
 *  1. Read the benchmark's own session list (the checked NEPSE index history).
 *  2. Find stocks whose last stored bar is behind the benchmark's last session.
 *  3. For each (up to `limit`), read real price history from the approved NEPSE
 *     source and write ONLY the sessions that are missing and valid.
 *  4. If the benchmark itself is behind the latest closed trading day, read the
 *     NEPSE index history and write the missing index sessions.
 *  5. Log the run and report what is still missing.
 *
 * Safety rules:
 *  - Upsert on (symbol, trade_date): running it twice writes the same rows.
 *  - Only closed, real sessions are written; a future/open session is skipped.
 *  - Values that fail validation are dropped, never coerced.
 *  - One run at a time (in-process lock); a second call returns `skipped`.
 */

type RunResult = {
  ok: boolean;
  skipped?: boolean;
  reason: string;
  benchmarkLast: string | null;
  expectedLast: string | null;
  missingSessions: string[];
  symbolsBehind: number;
  symbolsChecked: number;
  symbolsUpdated: number;
  barsWritten: number;
  indexBarsWritten: number;
  stillBehind: number;
  /** Symbols whose source had no bar after the stored one (did not trade). */
  noNewBars: number;
  errors: Array<{ symbol: string; error: string }>;
  durationMs: number;
};

const lock = globalThis as typeof globalThis & { __nepseCatchupRunning?: boolean };

function nptToday(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kathmandu" });
}

function addDays(iso: string, n: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
}

/** Calendar sessions between two dates, inclusive (app's own rule). */
function expectedSessions(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) if (isNepseTradingDay(d)) out.push(d);
  return out;
}

async function logSync(status: string, detail: string, durationMs: number, error?: string): Promise<void> {
  try {
    await db.execute({
      sql: `INSERT INTO sync_logs(ts, attempt, phase, status, detail, duration_ms, error)
            VALUES (?, 0, 'daily-catchup', ?, ?, ?, ?)`,
      args: [Date.now(), status, detail, durationMs, error ?? null],
    });
  } catch {
    /* logging must never break the job */
  }
}

async function saveReport(report: RunResult): Promise<void> {
  try {
    const dir = path.join(process.cwd(), "data", "reconciliation");
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, "daily-catchup-latest.json"), JSON.stringify(report, null, 2), "utf8");
  } catch {
    /* the file is a convenience copy; the DB log is the audit trail */
  }
}

/** Benchmark sessions stored in the chart database (newest first). */
async function benchmarkSessions(limit = 400): Promise<string[]> {
  const rows = await queryRows(
    `SELECT trade_date d FROM ohlcv_daily WHERE symbol = ? ORDER BY trade_date DESC LIMIT ?`,
    [CANONICAL_BENCHMARK, limit],
  );
  return rows.map((r) => String(r.d));
}

export async function runDailyCatchup(opts: {
  reason?: string;
  limit?: number;
  lookbackDays?: number;
  dryRun?: boolean;
} = {}): Promise<RunResult> {
  const started = Date.now();
  const reason = opts.reason ?? "cron";
  const limit = Math.min(Math.max(opts.limit ?? 40, 1), 200);
  const lookbackDays = Math.min(Math.max(opts.lookbackDays ?? 30, 1), 120);

  const base: RunResult = {
    ok: false,
    reason,
    benchmarkLast: null,
    expectedLast: null,
    missingSessions: [],
    symbolsBehind: 0,
    symbolsChecked: 0,
    symbolsUpdated: 0,
    barsWritten: 0,
    indexBarsWritten: 0,
    stillBehind: 0,
    noNewBars: 0,
    errors: [],
    durationMs: 0,
  };

  if (lock.__nepseCatchupRunning) return { ...base, skipped: true, reason: `${reason}: already running` };
  lock.__nepseCatchupRunning = true;

  try {
    const today = nptToday();
    const sessions = await benchmarkSessions();
    const benchmarkLast = sessions[0] ?? null;

    // The latest session that must have data: the last closed trading day.
    const calendar = expectedSessions(addDays(today, -lookbackDays), today);
    const closed = calendar.filter((d) => d < today);
    const expectedLast = closed.length ? closed[closed.length - 1] : null;

    const missingSessions = closed.filter((d) => !sessions.includes(d));

    // Stocks behind the benchmark's latest stored session.
    const lastRows = await queryRows(
      `SELECT symbol, MAX(trade_date) last FROM ohlcv_daily
       WHERE UPPER(symbol) NOT LIKE '%NEPSE%' GROUP BY symbol`,
    );
    const behind: Array<{ symbol: string; last: string | null }> = [];
    for (const r of lastRows) {
      const symbol = String(r.symbol);
      const last = r.last ? String(r.last) : null;
      if (!last || (benchmarkLast && last < benchmarkLast) || (expectedLast && last < expectedLast)) {
        behind.push({ symbol, last });
      }
    }
    // Closest to the benchmark first: those are the recent sessions that a
    // ranking actually depends on. Symbols with no bars at all go last, so a
    // permanently empty source never starves the symbols that can be healed.
    behind.sort((a, b) => {
      if (!a.last && !b.last) return a.symbol.localeCompare(b.symbol);
      if (!a.last) return 1;
      if (!b.last) return -1;
      return b.last.localeCompare(a.last);
    });

    const result: RunResult = {
      ...base,
      benchmarkLast,
      expectedLast,
      missingSessions,
      symbolsBehind: behind.length,
    };

    if (opts.dryRun) {
      result.ok = true;
      result.stillBehind = behind.length;
      result.durationMs = Date.now() - started;
      return result;
    }

    const sessionSet = new Set([...sessions, ...(expectedLast ? expectedSessions(addDays(expectedLast, -lookbackDays), expectedLast) : []), ...closed]);
    const targets = behind.slice(0, limit);

    for (const t of targets) {
      result.symbolsChecked++;
      try {
        const id = (await getProviderId(t.symbol)) ?? (await resolveSecurityId(t.symbol));
        if (!id) {
          result.errors.push({ symbol: t.symbol, error: "security id not found" });
          continue;
        }
        const history = await safeNepseCall(() => getPriceHistoryById(id, 2000), `Catch-up ${t.symbol}`);
        const content = ((history as { content?: any[] })?.content ?? []).filter(Boolean);
        const rows: DailyBarRow[] = [];
        for (const c of content) {
          const tradeDate = String(c.businessDate).slice(0, 10);
          if (!sessionSet.has(tradeDate)) continue;
          if (t.last && tradeDate <= t.last) continue;
          if (tradeDate >= today) continue; // never write an open/forecast session
          const bar = {
            symbol: t.symbol,
            tradeDate,
            open: Number(c.openPrice),
            high: Number(c.highPrice),
            low: Number(c.lowPrice),
            close: Number(c.closePrice),
            prevClose: Number(c.previousDayClosePrice) || null,
            volume: Number.isFinite(Number(c.totalTradedQuantity)) ? Number(c.totalTradedQuantity) : null,
            turnover: Number.isFinite(Number(c.totalTradedValue)) ? Number(c.totalTradedValue) : null,
            trades: Number.isFinite(Number(c.totalTrades)) ? Number(c.totalTrades) : null,
          };
          const check = validateDailyBar(bar, { isTradingDay: isNepseTradingDay(tradeDate) });
          if (check.status === "quarantined") continue;
          rows.push({ ...bar, source: "nepse price history (catch-up)", status: check.status });
        }
        if (rows.length) {
          const written = await upsertDailyBars(rows);
          if (written > 0) {
            result.symbolsUpdated++;
            result.barsWritten += written;
          }
        } else {
          // No bar after the stored one: the source shows no trade, so this is
          // not a stored-data gap. Reported, never filled with a guess.
          result.noNewBars++;
        }
      } catch (e) {
        result.errors.push({ symbol: t.symbol, error: (e as Error).message });
      }
    }

    // Benchmark catch-up: only the index history endpoint returns index bars.
    if (expectedLast && (!benchmarkLast || benchmarkLast < expectedLast)) {
      try {
        const history = await safeNepseCall(
          () => getNepse().requestGETAPI<{ content?: any[] }>("/api/nots/index/history/58?size=500&page=0"),
          "Catch-up index history",
        );
        const rows: DailyBarRow[] = [];
        for (const c of (history?.content ?? []).filter(Boolean)) {
          const tradeDate = String(c.businessDate).slice(0, 10);
          if (!sessionSet.has(tradeDate)) continue;
          if (benchmarkLast && tradeDate <= benchmarkLast) continue;
          if (tradeDate >= today) continue;
          const close = Number(c.closingIndex);
          const absChange = Number(c.absChange);
          const bar = {
            symbol: CANONICAL_BENCHMARK,
            tradeDate,
            open: Number(c.openIndex),
            high: Number(c.highIndex),
            low: Number(c.lowIndex),
            close,
            prevClose: Number.isFinite(absChange) ? Number((close - absChange).toFixed(2)) : null,
            volume: Number.isFinite(Number(c.turnoverVolume)) ? Number(c.turnoverVolume) : null,
            turnover: Number.isFinite(Number(c.turnoverValue)) ? Number(c.turnoverValue) : null,
            trades: Number.isFinite(Number(c.totalTransaction)) ? Number(c.totalTransaction) : null,
          };
          const check = validateDailyBar(bar, { isTradingDay: isNepseTradingDay(tradeDate), skipTurnoverCheck: true });
          if (check.status === "quarantined") continue;
          rows.push({ ...bar, source: "nepse index history (catch-up)", status: check.status });
        }
        if (rows.length) result.indexBarsWritten = await upsertDailyBars(rows);
      } catch (e) {
        result.errors.push({ symbol: CANONICAL_BENCHMARK, error: (e as Error).message });
      }
    }

    // Re-measure what is still behind after the run.
    const after = await queryRows(
      `SELECT symbol, MAX(trade_date) last FROM ohlcv_daily
       WHERE UPPER(symbol) NOT LIKE '%NEPSE%' GROUP BY symbol`,
    );
    const refLast = (await benchmarkSessions(1))[0] ?? expectedLast;
    result.stillBehind = after.filter((r) => {
      const last = r.last ? String(r.last) : null;
      return !last || (refLast != null && last < refLast);
    }).length;

    result.ok = result.errors.length === 0;
    result.durationMs = Date.now() - started;

    const stillList = after
      .filter((r) => {
        const last = r.last ? String(r.last) : null;
        return !last || (refLast != null && last < refLast);
      })
      .slice(0, 20)
      .map((r) => r.symbol);

    await logSync(
      result.ok ? "success" : "partial",
      `daily-catchup ${reason}: benchmark ${result.benchmarkLast ?? "none"}, checked ${result.symbolsChecked}, ` +
        `updated ${result.symbolsUpdated} (+${result.barsWritten} stock bars, ${result.indexBarsWritten} index bars), ` +
        `still behind ${result.stillBehind}${stillList.length ? ` e.g. ${stillList.join(",")}` : ""}`,
      result.durationMs,
      result.errors.length ? JSON.stringify(result.errors.slice(0, 5)) : undefined,
    );
    await saveReport(result);
    return result;
  } catch (e) {
    const failed: RunResult = {
      ...base,
      ok: false,
      reason: `${reason}: ${(e as Error).message}`,
      durationMs: Date.now() - started,
    };
    await logSync("error", `daily-catchup ${reason} failed`, failed.durationMs, (e as Error).message);
    return failed;
  } finally {
    lock.__nepseCatchupRunning = false;
  }
}
