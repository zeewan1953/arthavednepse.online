export type Candle = { high: number; low: number; close: number; tradeDate: string };

export function detectAmbiguity(candle: Candle, sl: number, target: number): boolean {
  // Both SL and target levels lie within the candle's high-low range.
  const touchedSL = candle.low <= sl && sl <= candle.high;
  const touchedTarget = candle.low <= target && target <= candle.high;
  return touchedSL && touchedTarget;
}
