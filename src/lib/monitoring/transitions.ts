export type Plan = {
  entryPrice: number;
  entryZoneLow: number | null;
  entryZoneHigh: number | null;
  stopLossCurrent: number;
  breakEven: number | null;
  trailingStop: number | null;
  target1: number | null;
  target2: number | null;
  target3: number | null;
  lifecycleStatus: string;
};

export type Transition = { newStatus: string; eventType: string; reason: string; slType?: string } | null;

export function evaluateTransition(plan: Plan, price: number, hasIntraday: boolean): Transition {
  const st = plan.lifecycleStatus;
  // Entry activation
  if (st === "BUY_CONFIRMED" || st === "WATCHLIST" || st === "SETUP_FORMING") {
    const lo = plan.entryZoneLow ?? plan.entryPrice * 0.995;
    const hi = plan.entryZoneHigh ?? plan.entryPrice * 1.005;
    if (price >= lo && price <= hi) {
      return { newStatus: "ACTIVE", eventType: "ENTRY_ACTIVATED", reason: "entry zone reached" };
    }
    return null;
  }
  if (st !== "ACTIVE" && st !== "TRAILING_ACTIVE" && st !== "BREAK_EVEN" && st !== "TARGET_1_HIT" && st !== "TARGET_2_HIT") return null;

  const sl = plan.trailingStop ?? plan.stopLossCurrent;
  // Stop loss hit (check first)
  if (price <= sl) {
    return { newStatus: "STOP_LOSS_HIT", eventType: "SL_HIT", reason: "price <= active stop", slType: plan.trailingStop ? "TRAILING" : "CURRENT" };
  }
  // Targets
  if (plan.target3 != null && price >= plan.target3 && (st === "ACTIVE" || st === "TRAILING_ACTIVE" || st === "BREAK_EVEN")) {
    return { newStatus: "TARGET_3_HIT", eventType: "T3_HIT", reason: "price >= T3" };
  }
  if (plan.target2 != null && price >= plan.target2 && (st === "ACTIVE" || st === "TRAILING_ACTIVE" || st === "BREAK_EVEN")) {
    return { newStatus: "TARGET_2_HIT", eventType: "T2_HIT", reason: "price >= T2" };
  }
  if (plan.target1 != null && price >= plan.target1 && st === "ACTIVE") {
    return { newStatus: "TARGET_1_HIT", eventType: "T1_HIT", reason: "price >= T1" };
  }
  // Break-even after T1
  if (st === "TARGET_1_HIT") {
    return { newStatus: "BREAK_EVEN", eventType: "BREAK_EVEN_APPLIED", reason: "T1 hit -> SL to entry" };
  }
  // Trailing after T2
  if (st === "TARGET_2_HIT") {
    return { newStatus: "TRAILING_ACTIVE", eventType: "TRAILING_UPDATED", reason: "T2 hit -> trailing active" };
  }
  return null;
}
