export type TradePlanInput = {
  entryPrice: number;
  stopLoss: number;
  atr?: number;
  riskReward?: number; // default 2
};

export type TradePlan = {
  entryPoint: number;
  entryZone: { low: number; high: number };
  initialStopLoss: number;
  structuralInvalidation: number;
  riskReward: number;
  target1: number;
  target2: number;
  target3: number;
  breakEven: number;
  trailingStop: number;
  finalExit: number;
  notes: string[];
};

export function buildTradePlan(input: TradePlanInput): TradePlan {
  const notes: string[] = [];
  const entry = input.entryPrice;
  const sl = input.stopLoss;
  const risk = Math.abs(entry - sl);
  const rr = input.riskReward ?? 2;
  const target1 = entry + risk * 1;
  const target2 = entry + risk * rr;
  const target3 = entry + risk * (rr + 1);
  const breakEven = entry;
  // trailing stop starts at SL, moves up with price; initial = SL
  const trailingStop = sl;
  const finalExit = target3;
  const structuralInvalidation = sl; // invalidation = stop loss level
  const atr = input.atr ?? risk;
  const zoneHalf = atr * 0.25;
  const entryZone = { low: Number((entry - zoneHalf).toFixed(4)), high: Number((entry + zoneHalf).toFixed(4)) };
  notes.push("partial profit at T1/T2; trail stop after T1");
  return {
    entryPoint: Number(entry.toFixed(4)),
    entryZone,
    initialStopLoss: Number(sl.toFixed(4)),
    structuralInvalidation: Number(structuralInvalidation.toFixed(4)),
    riskReward: rr,
    target1: Number(target1.toFixed(4)),
    target2: Number(target2.toFixed(4)),
    target3: Number(target3.toFixed(4)),
    breakEven: Number(breakEven.toFixed(4)),
    trailingStop: Number(trailingStop.toFixed(4)),
    finalExit: Number(finalExit.toFixed(4)),
    notes,
  };
}
