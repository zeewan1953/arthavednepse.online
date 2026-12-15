/**
 * Candlestick pattern screener (ShareHub-style).
 *
 * Runs the existing rule-based detector (`candlePattern` in
 * indicators-extra.ts) over the LAST stored daily bar (and the one before
 * it, since Engulfing/Marubozu need a previous bar) for every listed stock
 * with stored OHLCV. Only real stored bars are used; a symbol with no
 * complete last bar is skipped, never given an invented pattern.
 *
 * Pure builder: takes rows, returns screener rows.
 */

import { candlePattern } from "./charting/indicators-extra";
import type { Bar } from "./charting/indicators";

export type PatternTone = "bullish" | "bearish" | "neutral";

export function patternTone(name: string): PatternTone {
  if (
    name === "Hammer" ||
    name === "Bullish Engulfing" ||
    name === "Inverted Hammer" ||
    name === "Marubozu"
  ) {
    return "bullish";
  }
  if (name === "Hanging Man" || name === "Shooting Star" || name === "Bearish Engulfing") {
    return "bearish";
  }
  return "neutral"; // Doji
}

export type CandlePatternRow = {
  symbol: string;
  name: string | null;
  sector: string | null;
  patterns: string[];
  tones: PatternTone[];
  date: string;
  open: number | null;
  high: number | null;
  low: number | null;
  ltp: number | null;
  change: number | null;
  changePct: number | null;
};

export type LastBars = {
  symbol: string;
  name: string | null;
  sector: string | null;
  /** Oldest → newest, at least the last 2 sessions. */
  bars: Array<{
    tradeDate: string;
    open: number | null;
    high: number | null;
    low: number | null;
    close: number | null;
  }>;
};

function finiteOrNull(n: number | null | undefined): number | null {
  return typeof n === "number" && Number.isFinite(n) ? n : null;
}

export function toBar(b: LastBars["bars"][number]): Bar | null {
  const o = finiteOrNull(b.open);
  const h = finiteOrNull(b.high);
  const l = finiteOrNull(b.low);
  const c = finiteOrNull(b.close);
  if (o == null || h == null || l == null || c == null) return null;
  const t = Date.parse(b.tradeDate + "T00:00:00Z") / 1000;
  return { t: Number.isFinite(t) ? t : 0, o, h, l, c, v: -1 };
}

export function buildCandlePatternRows(inputs: LastBars[]): CandlePatternRow[] {
  const out: CandlePatternRow[] = [];
  for (const inp of inputs) {
    if (!inp.symbol || inp.bars.length === 0) continue;
    const last = inp.bars[inp.bars.length - 1];
    const prevRaw = inp.bars.length > 1 ? inp.bars[inp.bars.length - 2] : undefined;
    const lastBar = toBar(last);
    if (!lastBar) continue;
    const prevBar = prevRaw ? toBar(prevRaw) : undefined;
    const patterns = candlePattern(lastBar, prevBar ?? undefined);
    if (!patterns.length) continue;

    const prevClose = prevRaw ? finiteOrNull(prevRaw.close) : null;
    const ltp = finiteOrNull(last.close);
    const change = ltp != null && prevClose != null ? ltp - prevClose : null;
    const changePct = change != null && prevClose ? (change / prevClose) * 100 : null;

    out.push({
      symbol: inp.symbol,
      name: inp.name,
      sector: inp.sector,
      patterns,
      tones: patterns.map(patternTone),
      date: last.tradeDate,
      open: finiteOrNull(last.open),
      high: finiteOrNull(last.high),
      low: finiteOrNull(last.low),
      ltp,
      change,
      changePct,
    });
  }
  return out;
}
