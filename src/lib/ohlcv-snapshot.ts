import { saveDailyOhlcv } from "@/lib/db";
import { fetchMeroLaganiSummary } from "@/lib/merolagani";

export type SnapshotResult = {
  /** Rows accepted and written (batch upsert into stock_daily_ohlcv). */
  saved: number;
  /** Rows rejected by validation (missing symbol / non-positive close / bad numbers). */
  rejected: number;
  date: string;
  /** Set when the batch write itself failed; saved is 0 in that case. */
  error?: string;
};

type OhlcvInput = { symbol: string; open: number; high: number; low: number; close: number; volume: number; value: number };

/**
 * Persist today's daily OHLCV snapshot from MeroLagani turnover data.
 *
 * Uses the same schema and batch writer as every other OHLCV path
 * (stock_daily_ohlcv, PK (tradeDate, symbol)) — the previous inline SQL used
 * non-existent columns (`date`, `turnover`) and swallowed every error, so it
 * reported success while writing nothing. Rows are validated first and the
 * whole batch is written in one transaction; failures are reported, not hidden.
 */
export async function snapshotDailyOHLCV(): Promise<SnapshotResult> {
  const mero = await fetchMeroLaganiSummary();
  if (!mero?.turnover?.detail?.length) {
    return { saved: 0, rejected: 0, date: "" };
  }

  const dateStr = mero.turnover.date.slice(0, 10).replace(/\//g, "-");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return { saved: 0, rejected: mero.turnover.detail.length, date: dateStr, error: "invalid turnover date" };
  }

  const rows: OhlcvInput[] = [];
  let rejected = 0;
  for (const s of mero.turnover.detail) {
    const symbol = String(s.s ?? "").trim().toUpperCase();
    const open = Number(s.op);
    const high = Number(s.h);
    const low = Number(s.l);
    const close = Number(s.lp);
    const volume = Number(s.q);
    const value = Number(s.t);
    const valid =
      symbol.length > 0 &&
      [open, high, low, close].every((n) => Number.isFinite(n) && n > 0) &&
      Number.isFinite(volume) && volume >= 0 &&
      Number.isFinite(value) && value >= 0 &&
      high >= Math.max(open, close) && low <= Math.min(open, close) && high >= low;
    if (!valid) {
      rejected++;
      continue;
    }
    rows.push({ symbol, open, high, low, close, volume, value });
  }

  if (!rows.length) {
    return { saved: 0, rejected, date: dateStr };
  }

  try {
    await saveDailyOhlcv(dateStr, rows);
    return { saved: rows.length, rejected, date: dateStr };
  } catch (e) {
    return { saved: 0, rejected, date: dateStr, error: (e as Error)?.message ?? "batch write failed" };
  }
}
