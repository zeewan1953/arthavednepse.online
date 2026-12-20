import { listStockSymbols, queryRows } from "@/lib/charting/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

let cache: { at: number; data: any[] } | null = null;
const CACHE_MS = 10 * 60 * 1000;

export async function GET() {
  if (cache && Date.now() - cache.at < CACHE_MS) {
    return Response.json({ rows: cache.data, cached: true });
  }
  const symbols = await listStockSymbols().catch(() => []);
  const nameBySymbol = new Map(symbols.map((s) => [s.symbol, s]));

  const cutoff = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  // Aggregate high/low over the last ~52 weeks in one pass (no window function).
  const aggRows = await queryRows(
    `SELECT symbol, MAX(high) AS week52High, MIN(low) AS week52Low, COUNT(*) AS bars
     FROM ohlcv_daily
     WHERE trade_date >= ?
     GROUP BY symbol`,
    [cutoff],
  ).catch(() => []);

  // Latest close per symbol: one row per symbol with the max trade_date.
  const latestRows = await queryRows(
    `SELECT symbol, close AS lastClose
     FROM ohlcv_daily
     WHERE trade_date >= ?
       AND trade_date = (SELECT MAX(trade_date) FROM ohlcv_daily d2 WHERE d2.symbol = ohlcv_daily.symbol)`,
    [cutoff],
  ).catch(() => []);

  const lastCloseBySymbol = new Map<string, number>();
  for (const r of latestRows) {
    lastCloseBySymbol.set(String(r.symbol).toUpperCase(), Number(r.lastClose ?? 0));
  }

  const rows: any[] = [];
  for (const a of aggRows) {
    const sym = String(a.symbol).toUpperCase();
    const s = nameBySymbol.get(sym);
    if (!s) continue;
    const hi = Number(a.week52High);
    const lo = Number(a.week52Low);
    if (!Number.isFinite(hi) || !Number.isFinite(lo)) continue;
    rows.push({
      symbol: sym,
      name: s.name,
      sector: s.sector,
      lastClose: lastCloseBySymbol.get(sym) ?? 0,
      week52High: hi,
      week52Low: lo,
      bars: Number(a.bars ?? 0),
    });
  }

  // Preserve symbol order (A-Z).
  rows.sort((a, b) => a.symbol.localeCompare(b.symbol));

  cache = { at: Date.now(), data: rows };
  return Response.json({ rows, cached: false });
}