/**
 * Decide when the chart must reload history after a stream problem.
 *
 * A sequence jump means this client missed delta frames. A reconnect after a
 * long silence means the chart may have missed whole bars. Both cases need a
 * history reload; a normal first connection does not.
 */

export type ReconcileTracker = {
  sequence: number;
  wasConnected: boolean;
  disconnectedAt: number;
};

export type ReconcileState = {
  sequence: number;
  connected: boolean;
};

export const RECONNECT_GAP_MS = 10_000;

export function reconcileReason(
  prev: ReconcileTracker,
  next: ReconcileState,
  now: number,
): "gap" | "reconnect" | null {
  if (!next.connected) return null;
  if (!prev.wasConnected && prev.disconnectedAt > 0 && now - prev.disconnectedAt > RECONNECT_GAP_MS) {
    return "reconnect";
  }
  if (prev.sequence > 0 && next.sequence > prev.sequence + 1) return "gap";
  return null;
}
