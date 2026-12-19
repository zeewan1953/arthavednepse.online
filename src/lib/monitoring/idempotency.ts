export type LifecycleEventType =
  | "ENTRY_ACTIVATED"
  | "T1_HIT"
  | "T2_HIT"
  | "T3_HIT"
  | "SL_HIT"
  | "BREAK_EVEN_APPLIED"
  | "TRAILING_UPDATED"
  | "PARTIAL_EXIT"
  | "INVALIDATED"
  | "AMBIGUOUS"
  | "CLOSED"
  | "EXPIRED";

export function idempotencyKey(tradeUid: string, type: LifecycleEventType, suffix?: string): string {
  const base = `${tradeUid}:${type}`;
  return suffix ? `${base}:${suffix}` : base;
}
