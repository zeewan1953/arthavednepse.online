import type { Bar, Regime } from "./types";

function sma(values: number[], n: number): number {
  if (values.length < n) return NaN;
  const s = values.slice(-n);
  return s.reduce((a, b) => a + b, 0) / s.length;
}

export function classifyRegime(indexBars: Bar[], stockBarsList: Bar[][]): Regime {
  const closes = indexBars.map((b) => b.c);
  const indexClose = closes[closes.length - 1];
  const sma50 = sma(closes, 50);
  const sma200 = sma(closes, 200);
  const sma50prev = closes.length >= 60 ? sma(closes.slice(0, -10), 50) : sma50;
  const sma50Slope = sma50 - sma50prev;

  // breadth: % stocks with last close > SMA50
  let above = 0, total = 0;
  for (const bars of stockBarsList) {
    if (bars.length < 50) continue;
    const cs = bars.map((b) => b.c);
    const s50 = sma(cs, 50);
    total++;
    if (cs[cs.length - 1] > s50) above++;
  }
  const breadth = total > 0 ? (above / total) * 100 : 0;

  let type: Regime["type"] = "NEUTRAL";
  if (indexClose > sma50 && sma50Slope > 0 && indexClose > sma200) type = "BULL";
  else if (indexClose < sma200 || sma50Slope < 0) type = "BEAR";
  else type = "NEUTRAL";

  // secondary: if breadth very low, downgrade BULL to NEUTRAL
  if (type === "BULL" && breadth < 40) type = "NEUTRAL";

  return { type, indexClose, sma50, sma200, sma50Slope, breadth };
}