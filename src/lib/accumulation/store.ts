/**
 * Store-backed reads for the Accumulation engine.
 * Thin wrappers so the service never imports the DB module directly
 * and unit tests can stay pure. Server-side only.
 */
import "server-only";
import {
  db,
  getIndexDaily,
} from "@/lib/db";

export { getIndexDaily };
export {
  getBrokerAggDates,
  getLatestBrokerAggDate,
  getStockSector,
  getSectorSymbols,
  getStockName,
  getAccumulationDecisions,
  saveAccumulationDecision,
} from "@/lib/db";

export type DailyBarRow = {
  tradeDate: string;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  volume: number | null;
};

/** Daily bars for one symbol from the verified OHLC store (oldest first). */
export async function getDailyBarsList(symbol: string, limit = 365): Promise<DailyBarRow[]> {
  const r = await db.execute({
    sql: `SELECT tradeDate, open, high, low, close, volume
          FROM stock_daily_ohlcv WHERE symbol = ?
          ORDER BY tradeDate DESC LIMIT ?`,
    args: [symbol.toUpperCase(), limit],
  });
  return r.rows
    .map((row) => ({
      tradeDate: String(row.tradeDate),
      open: row.open == null ? null : Number(row.open),
      high: row.high == null ? null : Number(row.high),
      low: row.low == null ? null : Number(row.low),
      close: row.close == null ? null : Number(row.close),
      volume: row.volume == null || Number(row.volume) <= 0 ? null : Number(row.volume),
    }))
    .reverse();
}
