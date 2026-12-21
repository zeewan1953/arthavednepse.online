export type TradeLifecycleStatus =
  | "WATCHLIST"
  | "BUY_CONFIRMED"
  | "ACTIVE"
  | "TARGET_1_HIT"
  | "TARGET_2_HIT"
  | "TARGET_3_HIT"
  | "TRAILING_ACTIVE"
  | "STOP_LOSS_HIT"
  | "INVALIDATED"
  | "EXPIRED";

export type EngineSignal = "WATCHLIST" | "SETUP_FORMING" | "BUY_CANDIDATE" | "NO_TRADE" | "INVALIDATED";

export function initialStatusFromSignal(sig: EngineSignal): TradeLifecycleStatus {
  if (sig === "BUY_CANDIDATE") return "BUY_CONFIRMED";
  if (sig === "INVALIDATED") return "INVALIDATED";
  return "WATCHLIST";
}

// Lifecycle transitions (ACTIVE, TARGET HIT, SL HIT, TRAILING) require
// a price-monitoring worker and are not auto-computed here.
export const LIFECYCLE_NOTE = "ACTIVE/TARGET/SL/TRAILING transitions need a price monitor worker (next phase).";
