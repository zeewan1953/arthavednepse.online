// ─── Order blocks from EOD candles (Prompt 1.10 §C-ORDERFLOW) ───────────────
// Deterministic definition: the last opposing candle before an impulsive
// displacement (move > configured ATR multiple WITH a volume spike). A block
// is kept as a zone until mitigated (price returns and closes through it).
// This concept is weakly evidenced: the calibration script measures the
// hit/respect rate vs random levels; without lift it stays display-only.

import { atr } from "@/lib/level-trading/indicators";
import type { Bar } from "@/lib/level-trading/types";

export type OrderBlock = {
  kind: "bullish" | "bearish";
  date: string;
  index: number;
  low: number;
  high: number;
  displacementDate: string;
  displacementPct: number;
  /** True once price came back and closed through the zone. */
  mitigated: boolean;
};

export type OrderBlockConfig = {
  displacementAtrMultiple: number; // move in one bar > this × ATR
  volumeSpikeMultiple: number; // displacement bar volume ≥ this × 20d average
  lookbackBars: number;
};

export const ORDER_BLOCK_CONFIG: OrderBlockConfig = {
  displacementAtrMultiple: 1.0,
  volumeSpikeMultiple: 1.5,
  lookbackBars: 120,
};

/**
 * Detect order blocks in `bars` (oldest first). Pure; no future beyond `bars`.
 * Bullish block: last red candle before a strong up displacement bar.
 * Bearish block: last green candle before a strong down displacement bar.
 */
export function detectedOrderBlocks(bars: Bar[], cfg: OrderBlockConfig = ORDER_BLOCK_CONFIG): OrderBlock[] {
  const n = bars.length;
  if (n < 25) return [];
  const out: OrderBlock[] = [];
  for (let i = 21; i < n; i++) {
    const bar = bars[i];
    const prev = bars[i - 1];
    const a = atr(bars.slice(0, i), 14);
    if (a === null || !(a > 0)) continue;
    const avgVol20 = bars.slice(i - 20, i).reduce((s, b) => s + b.volume, 0) / 20;
    if (!(avgVol20 > 0) || bar.volume < cfg.volumeSpikeMultiple * avgVol20) continue;
    const move = bar.close - prev.close;
    const movePct = prev.close > 0 ? (move / prev.close) * 100 : 0;
    if (Math.abs(move) <= cfg.displacementAtrMultiple * a) continue;

    if (move > 0 && prev.close < prev.open) {
      // last opposing (red) candle before the up displacement
      out.push({ kind: "bullish", date: prev.date, index: i - 1, low: prev.low, high: prev.high, displacementDate: bar.date, displacementPct: Math.round(movePct * 100) / 100, mitigated: false });
    } else if (move < 0 && prev.close > prev.open) {
      out.push({ kind: "bearish", date: prev.date, index: i - 1, low: prev.low, high: prev.high, displacementDate: bar.date, displacementPct: Math.round(movePct * 100) / 100, mitigated: false });
    }
  }
  // Mitigation: mark blocks price later closed through.
  for (const b of out) {
    for (let i = b.index + 2; i < n; i++) {
      const c = bars[i].close;
      if (b.kind === "bullish" && c < b.low) {
        b.mitigated = true;
        break;
      }
      if (b.kind === "bearish" && c > b.high) {
        b.mitigated = true;
        break;
      }
    }
  }
  return out.filter((b) => b.index >= n - cfg.lookbackBars);
}

/**
 * Respect test used by calibration: within the next `windowBars` after a
 * block forms, does price react (touch the zone and close back on the
 * block's side) more often than at a random level? The calibration script
 * compares this against random-level baselines; here we only score the block.
 */
export function blockRespected(bars: Bar[], block: OrderBlock, windowBars = 20): boolean | null {
  const start = block.index + 2;
  for (let i = start; i < Math.min(bars.length, start + windowBars); i++) {
    const b = bars[i];
    const touched = b.low <= block.high && b.high >= block.low;
    if (!touched) continue;
    if (block.kind === "bullish") return b.close >= block.low;
    return b.close <= block.high;
  }
  return null; // never touched in window — no evidence either way
}
