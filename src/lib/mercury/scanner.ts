import type { OhlcvCandle } from "@/lib/db";
import type { MercuryEvent, MercuryEventType } from "./types";

function avg(arr: number[]) {
  if (!arr.length) return 0;
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

function make(symbol: string, type: MercuryEventType, price: number, volume: number, tf: string, status: MercuryEvent["status"], detail?: string): MercuryEvent {
  return { symbol, type, price, volume, timeframe: tf, status, detail };
}

export function scanMercury(symbol: string, candles: OhlcvCandle[], timeframe = "1D"): MercuryEvent[] {
  const events: MercuryEvent[] = [];
  if (!candles || candles.length < 2) {
    return [make(symbol, "PRICE_MOMENTUM", candles?.[candles.length - 1]?.close ?? 0, candles?.[candles.length - 1]?.volume ?? 0, timeframe, "NO_DATA", "insufficient candles")];
  }
  const last = candles[candles.length - 1];
  const price = last.close;
  const volume = last.volume;
  const prior = candles.slice(0, -1);
  const priorHighs = prior.map((c) => c.high);
  const priorLows = prior.map((c) => c.low);
  const resistance = prior.length ? Math.max(...priorHighs) : last.high;
  const support = prior.length ? Math.min(...priorLows) : last.low;
  const priorVolumes = prior.map((c) => c.volume).filter((v) => v > 0);
  const volAvg = avg(priorVolumes);
  const priorRanges = prior.map((c) => c.high - c.low);
  const rangeAvg = avg(priorRanges);

  // PRICE_MOMENTUM
  const prevClose = prior.length ? prior[prior.length - 1].close : price;
  const pct = prevClose ? ((price - prevClose) / prevClose) * 100 : 0;
  events.push(make(symbol, "PRICE_MOMENTUM", price, volume, timeframe,
    Math.abs(pct) >= 2 ? "DETECTED" : "UNAVAILABLE",
    `change ${pct.toFixed(2)}%`));

  // HIGH_VOLUME_SPIKE
  if (volAvg > 0) {
    const ratio = volume / volAvg;
    events.push(make(symbol, "HIGH_VOLUME_SPIKE", price, volume, timeframe,
      ratio >= 2 ? "DETECTED" : "UNAVAILABLE", `vol ratio ${ratio.toFixed(2)}x`));
  } else {
    events.push(make(symbol, "HIGH_VOLUME_SPIKE", price, volume, timeframe, "UNAVAILABLE", "no volume baseline"));
  }

  // UNUSUAL_VOLUME_EXPANSION
  if (volAvg > 0 && rangeAvg > 0) {
    const ratio = volume / volAvg;
    const rng = last.high - last.low;
    events.push(make(symbol, "UNUSUAL_VOLUME_EXPANSION", price, volume, timeframe,
      ratio >= 1.5 && rng > rangeAvg * 1.2 ? "DETECTED" : "UNAVAILABLE",
      `vol ${ratio.toFixed(2)}x, range ${rng.toFixed(2)} vs avg ${rangeAvg.toFixed(2)}`));
  } else {
    events.push(make(symbol, "UNUSUAL_VOLUME_EXPANSION", price, volume, timeframe, "UNAVAILABLE", "no baseline"));
  }

  // RESISTANCE_BREAKOUT
  events.push(make(symbol, "RESISTANCE_BREAKOUT", price, volume, timeframe,
    prior.length >= 5 && price > resistance ? "DETECTED" : "UNAVAILABLE",
    `close ${price} vs resistance ${resistance.toFixed(2)}`));

  // SUPPORT_BREAKDOWN
  events.push(make(symbol, "SUPPORT_BREAKDOWN", price, volume, timeframe,
    prior.length >= 5 && price < support ? "DETECTED" : "UNAVAILABLE",
    `close ${price} vs support ${support.toFixed(2)}`));

  // CONSOLIDATION_BREAKOUT: prior 5 ranges contracting, then break
  if (prior.length >= 6) {
    const recentRanges = prior.slice(-5).map((c) => c.high - c.low);
    const contracting = recentRanges.every((r, i) => i === 0 || r <= recentRanges[i - 1] * 1.05);
    const breakout = price > resistance;
    events.push(make(symbol, "CONSOLIDATION_BREAKOUT", price, volume, timeframe,
      contracting && breakout ? "DETECTED" : "UNAVAILABLE",
      contracting ? "contracting range" : "no contraction"));
  } else {
    events.push(make(symbol, "CONSOLIDATION_BREAKOUT", price, volume, timeframe, "UNAVAILABLE", "insufficient history"));
  }

  // BREAKOUT_RETEST: price within 1% of resistance after a recent breakout
  if (prior.length >= 3) {
    const recentBreakout = prior.slice(-3).some((c) => c.close > resistance * 0.995);
    const nearLevel = Math.abs(price - resistance) / resistance < 0.01;
    events.push(make(symbol, "BREAKOUT_RETEST", price, volume, timeframe,
      recentBreakout && nearLevel ? "DETECTED" : "UNAVAILABLE", "retest of broken level"));
  } else {
    events.push(make(symbol, "BREAKOUT_RETEST", price, volume, timeframe, "UNAVAILABLE", "insufficient history"));
  }

  // FAILED_BREAKOUT: broke above resistance then closed back below
  if (prior.length >= 2) {
    const broke = prior[prior.length - 2].close > resistance * 0.998;
    const failed = broke && price < resistance;
    events.push(make(symbol, "FAILED_BREAKOUT", price, volume, timeframe,
      failed ? "DETECTED" : "UNAVAILABLE", "false breakout"));
  } else {
    events.push(make(symbol, "FAILED_BREAKOUT", price, volume, timeframe, "UNAVAILABLE", "insufficient history"));
  }

  // LIQUIDITY_SWEEP: wick beyond prior high/low then close back inside
  const sweptHigh = last.high > resistance && price < resistance;
  const sweptLow = last.low < support && price > support;
  events.push(make(symbol, "LIQUIDITY_SWEEP", price, volume, timeframe,
    sweptHigh || sweptLow ? "DETECTED" : "UNAVAILABLE",
    sweptHigh ? "swept high" : sweptLow ? "swept low" : "no sweep"));

  return events;
}
