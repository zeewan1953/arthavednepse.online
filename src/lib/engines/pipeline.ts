import { getCandlesFromDb } from "@/lib/db";
import { scanMercury } from "@/lib/mercury/scanner";
import { analyzeVenus } from "@/lib/venus/smc";
import { computeOrderFlow } from "@/lib/orderflow";
import { classifyRegime } from "@/lib/regime";
import type { MercuryEvent } from "@/lib/mercury/types";
import type { VenusFeature } from "@/lib/venus/types";

export type SignalStatus = "WATCHLIST" | "SETUP_FORMING" | "BUY_CANDIDATE" | "NO_TRADE" | "INVALIDATED";

export type PositionType = "LONG" | "SHORT" | "BEARISH";

export type EngineResult = {
  symbol: string;
  timeframe: string;
  mercury: MercuryEvent[];
  venus: VenusFeature[];
  orderFlow: ReturnType<typeof computeOrderFlow>;
  regime: ReturnType<typeof classifyRegime>;
  signal: SignalStatus;
  positionType: PositionType;
  reasons: string[];
  evaluatedAt: number;
};

export async function runEngine(symbol: string, timeframe = "1D"): Promise<EngineResult> {
  const candles = await getCandlesFromDb(symbol, 60).catch(() => []);
  const mercury = scanMercury(symbol, candles, timeframe);
  const venus = analyzeVenus(symbol, candles, timeframe);
  const orderFlow = computeOrderFlow(symbol, candles, timeframe);
  const regime = classifyRegime(symbol, candles);

  const reasons: string[] = [];
  const hasBreakout = mercury.some((e) => e.status === "DETECTED" && (e.type === "RESISTANCE_BREAKOUT" || e.type === "CONSOLIDATION_BREAKOUT"));
  const hasVolume = mercury.some((e) => e.status === "DETECTED" && (e.type === "HIGH_VOLUME_SPIKE" || e.type === "UNUSUAL_VOLUME_EXPANSION"));
  const venusConfirm = venus.some((f) => f.status === "DETECTED" && (f.name === "BOS" || f.name === "CHoCH" || f.name === "MSS") && f.detail?.startsWith("bullish"));
  const regimeOk = regime.regime === "BULLISH_TREND" || regime.regime === "BREAKOUT_TRANSITION";

  let signal: SignalStatus = "NO_TRADE";
  let positionType: PositionType = "LONG";
  if (candles.length < 5) {
    signal = "NO_TRADE";
    reasons.push("insufficient candle data");
  } else if (hasBreakout && hasVolume && venusConfirm && regimeOk) {
    signal = "BUY_CANDIDATE";
    positionType = "LONG";
    reasons.push("breakout + volume + SMC confirmation + bullish regime");
  } else if (hasBreakout || hasVolume) {
    signal = "SETUP_FORMING";
    positionType = "LONG";
    reasons.push("partial conditions met");
  } else {
    signal = "WATCHLIST";
    positionType = "LONG";
    reasons.push("monitoring");
  }
  // invalidated if bearish regime with breakdown -> bearish/short (not executable on NEPSE)
  const breakdown = mercury.some((e) => e.status === "DETECTED" && e.type === "SUPPORT_BREAKDOWN");
  if (breakdown && regime.regime === "BEARISH_TREND") {
    signal = "INVALIDATED";
    positionType = "BEARISH";
    reasons.push("support breakdown in bearish regime (SHORT SIGNAL — NOT EXECUTABLE)");
  }

  return {
    symbol, timeframe, mercury, venus, orderFlow, regime, signal, positionType, reasons, evaluatedAt: Date.now(),
  };
}
