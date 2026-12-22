// Web Worker: heavy per-symbol analysis off the main thread.
//
// The worker imports the SAME pure functions the UI used before, so the result
// is identical by construction. It only moves the work off the main thread.
import { generateSignal, type Candle } from "@/tactical-analysis/calculation/signalEngine";
import { breakout } from "@/tactical-analysis/calculation/breakout";

export type AnalysisRequest = { id: number; candles: Candle[]; ltp: number };

self.addEventListener("message", (event: MessageEvent<AnalysisRequest>) => {
  const { id, candles, ltp } = event.data ?? {};
  if (!Array.isArray(candles) || typeof ltp !== "number") return;
  try {
    const enough = candles.length >= 22;
    const signal = enough ? generateSignal(candles, ltp) : null;
    const brk = enough ? breakout(candles, ltp) : null;
    (self as unknown as Worker).postMessage({ id, signal, breakout: brk });
  } catch (error) {
    (self as unknown as Worker).postMessage({ id, error: (error as Error)?.message ?? "analysis failed" });
  }
});
