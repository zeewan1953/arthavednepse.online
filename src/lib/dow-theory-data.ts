import "server-only";
import { execute } from "@/lib/db";

export type IndexInfo = { name: string; sector: string | null };

const INDEX_SECTOR_MAP: Record<string, string | null> = {
  "NEPSE Index": null, // all
  "Banking SubIndex": "Commercial Banks",
  "Development Bank Index": "Development Banks",
  "Finance Index": "Finance",
  "Hotels And Tourism Index": "Hotels And Tourism",
  "HydroPower Index": "Hydro Power",
  "Investment Index": "Investment",
  "Life Insurance": "Life Insurance",
  "Manufacturing And Processing": "Manufacturing And Processing",
  "Microfinance Index": "Microfinance",
  "Mutual Fund": "Mutual Fund",
  "Non Life Insurance": "Non Life Insurance",
  "Others Index": "Others",
  "Trading Index": "Tradings",
};

export function indexSector(indexName: string): string | null {
  return Object.prototype.hasOwnProperty.call(INDEX_SECTOR_MAP, indexName)
    ? INDEX_SECTOR_MAP[indexName]
    : null;
}

export function isKnownIndex(indexName: string): boolean {
  return Object.prototype.hasOwnProperty.call(INDEX_SECTOR_MAP, indexName);
}

export async function listIndices(): Promise<string[]> {
  const r = await execute("SELECT DISTINCT indexName FROM index_daily ORDER BY indexName");
  return r.rows.map((row) => String(row.indexName));
}

export async function getIndexCandles(indexName: string, limit = 500): Promise<import("@/lib/dow-theory").DowCandle[]> {
  const r = await execute(
    "SELECT tradeDate, open, high, low, close, volume FROM index_daily WHERE indexName = ? ORDER BY tradeDate ASC",
    [indexName],
  );
  const rows = r.rows.map((row) => ({
    date: String(row.tradeDate),
    open: Number(row.open),
    high: Number(row.high),
    low: Number(row.low),
    close: Number(row.close),
    volume: row.volume == null ? null : Number(row.volume),
  }));
  return rows.slice(Math.max(0, rows.length - limit));
}

export async function getStocksForIndex(indexName: string): Promise<{ symbol: string; name: string; sector: string }[]> {
  if (indexName === "NEPSE Index") {
    const r = await execute(
      "SELECT ssm.symbol, COALESCE(st.name, ssm.symbol) AS name, ssm.sector FROM stock_sector_mapping ssm LEFT JOIN stocks st ON st.symbol = ssm.symbol ORDER BY ssm.symbol",
    );
    return r.rows.map((row) => ({ symbol: String(row.symbol), name: String(row.name), sector: String(row.sector) }));
  }
  const sector = INDEX_SECTOR_MAP[indexName];
  if (sector == null) return [];
  const r = await execute(
    "SELECT ssm.symbol, COALESCE(st.name, ssm.symbol) AS name, ssm.sector FROM stock_sector_mapping ssm LEFT JOIN stocks st ON st.symbol = ssm.symbol WHERE ssm.sector = ? ORDER BY ssm.symbol",
    [sector],
  );
  return r.rows.map((row) => ({ symbol: String(row.symbol), name: String(row.name), sector: String(row.sector) }));
}

export async function getStockCandlesBatch(symbols: string[], limit = 500): Promise<Map<string, import("@/lib/dow-theory").DowCandle[]>> {
  const result = new Map<string, import("@/lib/dow-theory").DowCandle[]>();
  if (!symbols.length) return result;
  const placeholders = symbols.map(() => "?").join(",");
  const r = await execute(
    `SELECT tradeDate, symbol, open, high, low, close, volume FROM stock_daily_ohlcv WHERE symbol IN (${placeholders}) ORDER BY symbol, tradeDate`,
    symbols,
  );
  const bySym = new Map<string, any[]>();
  for (const row of r.rows) {
    const sym = String(row.symbol);
    if (!bySym.has(sym)) bySym.set(sym, []);
    bySym.get(sym)!.push({
      date: String(row.tradeDate),
      open: Number(row.open),
      high: Number(row.high),
      low: Number(row.low),
      close: Number(row.close),
      volume: row.volume == null ? null : Number(row.volume),
    });
  }
  for (const sym of symbols) {
    const rows = bySym.get(sym) || [];
    result.set(sym, rows.slice(Math.max(0, rows.length - limit)));
  }
  return result;
}

export async function getStockCandles(symbol: string, limit = 500): Promise<import("@/lib/dow-theory").DowCandle[]> {
  const r = await execute(
    "SELECT tradeDate, open, high, low, close, volume FROM stock_daily_ohlcv WHERE symbol = ? ORDER BY tradeDate ASC",
    [symbol],
  );
  const rows = r.rows.map((row) => ({
    date: String(row.tradeDate),
    open: Number(row.open),
    high: Number(row.high),
    low: Number(row.low),
    close: Number(row.close),
    volume: row.volume == null ? null : Number(row.volume),
  }));
  return rows.slice(Math.max(0, rows.length - limit));
}

export async function getStockName(symbol: string): Promise<string> {
  const r = await execute("SELECT name FROM stocks WHERE symbol = ? LIMIT 1", [symbol]);
  return r.rows[0] ? String(r.rows[0].name) : symbol;
}