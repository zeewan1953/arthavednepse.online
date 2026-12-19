export function walkExit(candles: any[], i: number, plan: any, sl: number, riskPerShare: number): { exitPrice: number; exitReason: string; exitIdx: number; ambiguous: boolean } {
  let trailingSL = sl;
  let t1Hit = false;
  let exitPrice = candles[i].close;
  let exitReason = "OPEN";
  let exitIdx = i;
  let ambiguous = false;
  for (let j = i + 1; j < candles.length; j++) {
    const c = candles[j];
    const hitsSL = c.low <= trailingSL;
    const hitsT1 = c.high >= plan.target1;
    const hitsT2 = c.high >= plan.target2;
    const hitsT3 = c.high >= plan.target3;
    const gapThroughSL = c.open <= trailingSL;
    const gapThroughT3 = c.open >= plan.target3;
    if (hitsSL && (hitsT1 || hitsT2 || hitsT3)) { ambiguous = true; }
    if (gapThroughSL) { exitPrice = c.open; exitReason = "STOP_LOSS_HIT"; exitIdx = j; break; }
    if (gapThroughT3) { exitPrice = c.open; exitReason = "TARGET_3_HIT"; exitIdx = j; break; }
    if (hitsSL) { exitPrice = trailingSL; exitReason = "STOP_LOSS_HIT"; exitIdx = j; break; }
    if (hitsT3) { exitPrice = plan.target3; exitReason = "TARGET_3_HIT"; exitIdx = j; break; }
    if (hitsT1) { t1Hit = true; trailingSL = Math.max(trailingSL, plan.breakEven); }
    if (t1Hit) { const candidate = c.close - riskPerShare; trailingSL = Math.max(trailingSL, candidate); }
    exitPrice = c.close; exitIdx = j;
    if (j - i >= 20) { exitReason = "EXPIRED"; exitIdx = j; exitPrice = c.close; break; }
  }
  if (exitReason === "OPEN") exitReason = "EXPIRED";
  return { exitPrice, exitReason, exitIdx, ambiguous };
}

