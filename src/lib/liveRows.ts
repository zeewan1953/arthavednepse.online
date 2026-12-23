"use client";

/**
 * Map the stream's normalised rows to the older `LiveMarketData` shape used by
 * pages that predate the socket. One mapper, so those pages read the stream
 * without changing their render code.
 */

import type { MarketFields } from "@/lib/useMarketStream";

export type LegacyLiveRow = {
  symbol: string;
  lastTradedPrice: number;
  percentageChange: number;
  totalTradeQuantity: number;
  totalTradeValue: number;
  openPrice: number;
  highPrice: number;
  lowPrice: number;
  lastTradedVolume?: number;
};

export function rowsToLegacy(
  rows: Map<string, MarketFields>,
): { data: LegacyLiveRow[]; count: number } {
  const data: LegacyLiveRow[] = [];
  for (const [symbol, f] of rows) {
    const ltp = f.ltp ?? 0;
    const volume = f.volume ?? 0;
    data.push({
      symbol,
      lastTradedPrice: ltp,
      percentageChange: f.pct ?? 0,
      totalTradeQuantity: volume,
      totalTradeValue: f.value ?? volume * ltp,
      openPrice: f.open ?? ltp,
      highPrice: f.high ?? ltp,
      lowPrice: f.low ?? ltp,
      lastTradedVolume: volume,
    });
  }
  data.sort((a, b) => a.symbol.localeCompare(b.symbol));
  return { data, count: data.length };
}
