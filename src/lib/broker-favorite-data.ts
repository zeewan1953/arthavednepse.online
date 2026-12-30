import "server-only";
import { queryRows } from "@/lib/charting/store";
import { TRADING_DAYS } from "@/lib/trading-constants";

export async function favoriteRangeDates(range: string): Promise<string[]> {
  const rows = (await queryRows(
    "SELECT DISTINCT tradeDate FROM broker_daily_agg ORDER BY tradeDate DESC",
  )) as any[];
  const n = TRADING_DAYS[range] ?? 1;
  return rows.slice(0, Math.min(n, rows.length)).map((r) => String(r.tradeDate));
}

export type FavoriteStockChip = { symbol: string; qty: number; amt: number };
export type FavoriteBrokerTop = {
  code: string;
  topStocks: FavoriteStockChip[];
  topSellStocks: FavoriteStockChip[];
};

export async function favoriteBrokerTopStocks(range: string): Promise<{
  from: string | null;
  to: string | null;
  brokers: FavoriteBrokerTop[];
}> {
  const dates = await favoriteRangeDates(range);
  if (!dates.length) return { from: null, to: null, brokers: [] };
  const placeholders = dates.map(() => "?").join(",");
  const rows = (await queryRows(
    `SELECT brokerId, stockSymbol, SUM(buyQty) AS bq, SUM(buyAmt) AS ba, SUM(sellQty) AS sq, SUM(sellAmt) AS sa
     FROM broker_daily_agg WHERE tradeDate IN (${placeholders}) GROUP BY brokerId, stockSymbol`,
    dates,
  )) as any[];
  const byBroker = new Map<string, { buy: FavoriteStockChip[]; sell: FavoriteStockChip[] }>();
  for (const r of rows) {
    const code = String(r.brokerId);
    if (!byBroker.has(code)) byBroker.set(code, { buy: [], sell: [] });
    const e = byBroker.get(code)!;
    const sym = String(r.stockSymbol);
    const bq = Number(r.bq) || 0;
    const sq = Number(r.sq) || 0;
    if (bq > 0) e.buy.push({ symbol: sym, qty: bq, amt: Number(r.ba) || 0 });
    if (sq > 0) e.sell.push({ symbol: sym, qty: sq, amt: Number(r.sa) || 0 });
  }
  const out: FavoriteBrokerTop[] = [...byBroker.entries()].map(([code, e]) => ({
    code,
    topStocks: e.buy.sort((a, b) => b.qty - a.qty).slice(0, 5),
    topSellStocks: e.sell.sort((a, b) => b.qty - a.qty).slice(0, 5),
  }));
  out.sort((a, b) => Number(a.code) - Number(b.code) || a.code.localeCompare(b.code));
  return { from: dates[dates.length - 1], to: dates[0], brokers: out };
}

export type FavoriteStockBroker = {
  code: string;
  buyQty: number;
  buyAmt: number;
  avgBuyRate: number;
  sellQty: number;
  sellAmt: number;
  avgSellRate: number;
  netQty: number;
  netAmt: number;
  matchedQty: number;
  holdingQty: number;
  holdingAmt: number;
};

export type FavoriteStockDetail = {
  symbol: string;
  from: string | null;
  to: string | null;
  close: number | null;
  prevClose: number | null;
  changePct: number | null;
  avgHigh: number | null;
  avgLow: number | null;
  high52: number | null;
  low52: number | null;
  totals: {
    buyQty: number; buyAmt: number; avgBuyRate: number;
    sellQty: number; sellAmt: number; avgSellRate: number;
    netQty: number; netAmt: number;
    matchedQty: number; holdingQty: number; holdingAmt: number;
  };
  brokers: FavoriteStockBroker[];
};

export async function favoriteStockBrokers(symbol: string, range: string): Promise<FavoriteStockDetail> {
  const empty: FavoriteStockDetail = {
    symbol, from: null, to: null, close: null, prevClose: null, changePct: null,
    avgHigh: null, avgLow: null, high52: null, low52: null,
    totals: { buyQty: 0, buyAmt: 0, avgBuyRate: 0, sellQty: 0, sellAmt: 0, avgSellRate: 0, netQty: 0, netAmt: 0, matchedQty: 0, holdingQty: 0, holdingAmt: 0 },
    brokers: [],
  };
  const dates = await favoriteRangeDates(range);
  if (!dates.length) return empty;
  const placeholders = dates.map(() => "?").join(",");
  const rows = (await queryRows(
    `SELECT brokerId, SUM(buyQty) AS bq, SUM(buyAmt) AS ba, SUM(sellQty) AS sq, SUM(sellAmt) AS sa
     FROM broker_daily_agg WHERE tradeDate IN (${placeholders}) AND stockSymbol = ? GROUP BY brokerId`,
    [...dates, symbol],
  )) as any[];

  const brokers: FavoriteStockBroker[] = rows
    .map((r) => {
      const buyQty = Number(r.bq) || 0;
      const buyAmt = Number(r.ba) || 0;
      const sellQty = Number(r.sq) || 0;
      const sellAmt = Number(r.sa) || 0;
      const netQty = buyQty - sellQty;
      const netAmt = buyAmt - sellAmt;
      return {
        code: String(r.brokerId),
        buyQty, buyAmt,
        avgBuyRate: buyQty > 0 ? buyAmt / buyQty : 0,
        sellQty, sellAmt,
        avgSellRate: sellQty > 0 ? sellAmt / sellQty : 0,
        netQty, netAmt,
        matchedQty: Math.min(buyQty, sellQty),
        holdingQty: netQty > 0 ? netQty : 0,
        holdingAmt: netAmt > 0 ? netAmt : 0,
      };
    })
    .sort((a, b) => b.buyQty - a.buyQty);

  const t = brokers.reduce(
    (acc, b) => {
      acc.buyQty += b.buyQty; acc.buyAmt += b.buyAmt;
      acc.sellQty += b.sellQty; acc.sellAmt += b.sellAmt;
      acc.netQty += b.netQty; acc.netAmt += b.netAmt;
      acc.matchedQty += b.matchedQty;
      acc.holdingQty += b.holdingQty; acc.holdingAmt += b.holdingAmt;
      return acc;
    },
    { buyQty: 0, buyAmt: 0, sellQty: 0, sellAmt: 0, netQty: 0, netAmt: 0, matchedQty: 0, holdingQty: 0, holdingAmt: 0 },
  );

  // Price stats from the daily candles (real bars only).
  const yearAgo = new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10);
  const bars = (await queryRows(
    `SELECT trade_date, close, high, low FROM ohlcv_daily WHERE symbol = ? AND trade_date >= ? AND close IS NOT NULL ORDER BY trade_date ASC`,
    [symbol, yearAgo],
  )) as any[];
  let close: number | null = null, prevClose: number | null = null;
  let avgHigh: number | null = null, avgLow: number | null = null;
  let high52: number | null = null, low52: number | null = null;
  if (bars.length) {
    const highs = bars.map((b) => Number(b.high ?? b.close)).filter((n) => Number.isFinite(n) && n > 0);
    const lows = bars.map((b) => Number(b.low ?? b.close)).filter((n) => Number.isFinite(n) && n > 0);
    high52 = highs.length ? Math.max(...highs) : null;
    low52 = lows.length ? Math.min(...lows) : null;
    avgHigh = highs.length ? highs.reduce((a, b) => a + b, 0) / highs.length : null;
    avgLow = lows.length ? lows.reduce((a, b) => a + b, 0) / lows.length : null;
    const last = bars[bars.length - 1];
    close = Number(last.close) || null;
    if (bars.length > 1) prevClose = Number(bars[bars.length - 2].close) || null;
  }
  const changePct = close != null && prevClose ? ((close - prevClose) / prevClose) * 100 : null;

  return {
    symbol,
    from: dates[dates.length - 1],
    to: dates[0],
    close, prevClose, changePct,
    avgHigh, avgLow, high52, low52,
    totals: {
      ...t,
      avgBuyRate: t.buyQty > 0 ? t.buyAmt / t.buyQty : 0,
      avgSellRate: t.sellQty > 0 ? t.sellAmt / t.sellQty : 0,
    },
    brokers,
  };
}
