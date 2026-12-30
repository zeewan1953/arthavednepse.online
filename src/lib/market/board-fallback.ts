import type { MeroMarketSummary, MeroStock } from "@/lib/merolagani";

/**
 * Pure helpers for the live-board failover.
 *
 * Why: the live sync stops completely when MeroLagani returns no rows, even
 * when the official NEPSE direct board answered in the same tick. These
 * helpers turn the NEPSE board into the same shape the sync already uses, so
 * one dead provider no longer freezes the board, the daily bars or the
 * 1-minute candles. Nothing is invented: a row without a real OHLC is dropped.
 *
 * No server-only import here, so unit tests can call these directly.
 */

export type FallbackRow = {
  symbol: string;
  ltp: number;
  quantity: number;
  open: number;
  high: number;
  low: number;
  prevClose: number;
  averagePrice: number;
  pctChange: number;
};

export type FallbackBar = {
  symbol: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  turnover: number;
  source: string;
};

/** Change of a stock against its previous close, in percent (0 when unknown). */
function pctOf(r: FallbackRow): number {
  if (Number.isFinite(r.pctChange) && r.pctChange !== 0) return r.pctChange;
  if (r.prevClose > 0 && r.ltp > 0) return ((r.ltp - r.prevClose) / r.prevClose) * 100;
  return 0;
}

/**
 * NEPSE direct board -> MeroMarketSummary shape. The sync can then run its
 * normal write path untouched. Empty strings mark the fields the official
 * board does not give (overall turnover text, sector rows).
 */
export function summaryFromBoard(rows: FallbackRow[], date: string): MeroMarketSummary | null {
  const real = rows.filter((r) => r && r.symbol && r.ltp > 0);
  if (!real.length) return null;
  const stock: MeroStock[] = real.map((r) => ({
    s: r.symbol,
    lp: r.ltp,
    c: r.prevClose > 0 ? r.ltp - r.prevClose : 0,
    q: Number.isFinite(r.quantity) ? r.quantity : 0,
  }));
  return {
    mt: "fallback-nepse-direct",
    overall: { d: date, t: "", q: "", tn: "", st: "", mc: "", fc: "" },
    turnover: {
      date,
      detail: real.map((r) => ({
        s: r.symbol,
        n: r.symbol,
        lp: r.ltp,
        t: Math.round(r.ltp * (Number.isFinite(r.quantity) ? r.quantity : 0)),
        pc: pctOf(r),
        h: r.high,
        l: r.low,
        op: r.open,
        q: Number.isFinite(r.quantity) ? r.quantity : 0,
      })),
    },
    sector: { date, detail: [] },
    broker: { date, detail: [] },
    stock: { date, detail: stock },
  };
}

/**
 * NEPSE direct board -> checked daily bars. A row must carry a real open,
 * high and low; otherwise it is rejected (never filled with a guess).
 */
export function barsFromBoard(
  rows: FallbackRow[],
  date: string,
): { bars: FallbackBar[]; rejected: Array<{ symbol: string; issue: string }> } {
  const bars: FallbackBar[] = [];
  const rejected: Array<{ symbol: string; issue: string }> = [];
  for (const r of rows) {
    if (!r || !r.symbol) continue;
    if (!(r.ltp > 0)) continue;
    if (!(r.open > 0) || !(r.high > 0) || !(r.low > 0)) {
      rejected.push({ symbol: r.symbol, issue: "missing_ohlc" });
      continue;
    }
    let high = r.high;
    let low = r.low;
    if (high < Math.max(r.open, r.ltp)) high = Math.max(r.open, r.ltp);
    if (low > Math.min(r.open, r.ltp)) low = Math.min(r.open, r.ltp);
    const qty = Number.isFinite(r.quantity) && r.quantity > 0 ? r.quantity : 0;
    const turnover = r.averagePrice > 0 ? Math.round(r.averagePrice * qty) : Math.round(r.ltp * qty);
    bars.push({
      symbol: r.symbol,
      open: r.open,
      high,
      low,
      close: r.ltp,
      volume: qty,
      turnover,
      source: `nepse-direct:${date}`,
    });
  }
  return { bars, rejected };
}

/**
 * Rotating window of symbols for the provider verification. The full board is
 * checked at the daily close; during the session a small window keeps each
 * tick fast and still covers every symbol over a few minutes.
 */
export function sampleWindow<T>(items: T[], size: number, cursor: number): T[] {
  if (!items.length) return [];
  if (size <= 0 || size >= items.length) return items;
  const start = ((cursor % items.length) + items.length) % items.length;
  const out: T[] = [];
  for (let i = 0; i < size; i++) out.push(items[(start + i) % items.length]);
  return out;
}
