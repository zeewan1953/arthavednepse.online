export type ExitPolicy = "baseline" | "breakeven_0.5R" | "breakeven_1.0R" | "partial_tp";

export function walkExit(
  candles: any[],
  i: number,
  plan: any,
  sl: number,
  riskPerShare: number,
  entryPrice?: number,
  policy: ExitPolicy = "baseline",
  timeStopBars = 20,
  beTriggerR?: number,
  beTrail?: boolean,
  beFeeBufferPct = 0
): { exitPrice: number; exitReason: string; exitIdx: number; ambiguous: boolean; maeR: number; mfeR: number } {
  let trailingSL = sl;
  let t1Hit = false;
  let partialHit = false;
  let partialPrice = plan.target1;
  let exitPrice = candles[i].close;
  let exitReason = "OPEN";
  let exitIdx = i;
  let ambiguous = false;
  const entry = entryPrice ?? candles[i].close;
  const risk = riskPerShare > 0 ? riskPerShare : Math.max(0.0001, entry - sl);
  let bestHigh = -Infinity;
  let worstLow = Infinity;
  for (let j = i + 1; j < candles.length; j++) {
    const c = candles[j];
    bestHigh = Math.max(bestHigh, c.high);
    worstLow = Math.min(worstLow, c.low);
    const hitsSL = c.low <= trailingSL;
    const hitsT1 = c.high >= plan.target1;
    const hitsT2 = c.high >= plan.target2;
    const hitsT3 = c.high >= plan.target3;
    const gapThroughSL = c.open <= trailingSL;
    const gapThroughT3 = c.open >= plan.target3;
    if (hitsSL && (hitsT1 || hitsT2 || hitsT3)) { ambiguous = true; }

    const blend = (raw: number) => (partialHit ? 0.5 * partialPrice + 0.5 * raw : raw);

    // Conservative rule: when the same candle touches stop and target, the stop fills first.
    if (gapThroughSL) { exitPrice = blend(c.open); exitReason = "STOP_LOSS_HIT"; exitIdx = j; break; }
    if (gapThroughT3) { exitPrice = blend(c.open); exitReason = "TARGET_3_HIT"; exitIdx = j; break; }
    if (hitsSL) { exitPrice = blend(trailingSL); exitReason = "STOP_LOSS_HIT"; exitIdx = j; break; }
    if (hitsT3) { exitPrice = blend(plan.target3); exitReason = "TARGET_3_HIT"; exitIdx = j; break; }

    // Break-even / management triggers.
    let triggerBE = false;
    if (beTriggerR != null) {
      if (!t1Hit && bestHigh >= entry + beTriggerR * risk) triggerBE = true;
    } else if (policy === "baseline" || policy === "partial_tp") {
      if (hitsT1) triggerBE = true;
    } else if (policy === "breakeven_0.5R") {
      if (!t1Hit && bestHigh >= entry + 0.5 * risk) triggerBE = true;
    } else if (policy === "breakeven_1.0R") {
      if (!t1Hit && bestHigh >= entry + 1.0 * risk) triggerBE = true;
    }
    if (triggerBE) {
      t1Hit = true;
      const beLevel = entry * (1 + beFeeBufferPct) ;
      trailingSL = Math.max(trailingSL, beLevel);
      if (policy === "partial_tp") { partialHit = true; partialPrice = plan.target1; }
    }
    // Trailing control.
    const trail = beTrail != null ? beTrail : (policy === "baseline" || policy === "partial_tp");
    if (t1Hit && trail) {
      const candidate = c.close - riskPerShare;
      trailingSL = Math.max(trailingSL, candidate);
    }

    exitPrice = blend(c.close); exitIdx = j;
    if (j - i >= timeStopBars) { exitReason = "EXPIRED"; exitIdx = j; exitPrice = blend(c.close); break; }
  }
  if (exitReason === "OPEN") exitReason = "EXPIRED";
  const mfeR = Number(((bestHigh - entry) / risk).toFixed(4));
  const maeR = Number(((entry - worstLow) / risk).toFixed(4));
  return { exitPrice, exitReason, exitIdx, ambiguous, maeR, mfeR };
}
