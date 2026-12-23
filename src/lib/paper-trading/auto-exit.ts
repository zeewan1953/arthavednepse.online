import "server-only";

/**
 * Automatic exits for a monitored plan.
 *
 * A hit target or a hit trailing stop must do more than change a status row:
 * the shares have to be sold, so the trade finishes and the net profit or
 * loss (after both sides' commission) is booked in history.
 *
 * The sell is placed at the live price and filled at once by the matcher,
 * because the monitor only calls this when the price is already past the
 * level. A partial sell keeps the rest of the position for the trailing stop.
 */

import { ensureAccount, getHolding, placeOrder, matchOrders } from "./matcher";

export type ExitReason = "TARGET_1_HIT" | "TARGET_2_HIT" | "TARGET_3_HIT" | "STOP_LOSS_HIT";

/** Fraction of the original position to sell for each event. */
const FRACTION: Record<ExitReason, number> = {
  TARGET_1_HIT: 0.4,
  TARGET_2_HIT: 0.8,
  TARGET_3_HIT: 1,
  STOP_LOSS_HIT: 1,
};

export type ExitResult = { ok: boolean; sold: number; reason?: string };

/**
 * Sell part (or all) of the position for an exit event.
 * `positionSize` is the plan's original quantity; only the part that is still
 * held is sold, so repeated events can never oversell.
 */
export async function sellForExit(
  symbol: string,
  price: number,
  reason: ExitReason,
  positionSize: number,
): Promise<ExitResult> {
  if (!(price > 0)) return { ok: false, sold: 0, reason: "no price" };
  const account = await ensureAccount();
  const holding = await getHolding(account.id, symbol);
  if (!holding || holding.quantity <= 0) return { ok: false, sold: 0, reason: "no holding" };

  const target = Math.ceil(Math.max(1, positionSize) * FRACTION[reason]);
  const qty = Math.min(holding.quantity, target);
  if (qty <= 0) return { ok: false, sold: 0, reason: "nothing to sell" };

  const order = await placeOrder(account.id, symbol, "SELL", price, qty);
  if (!order.ok) return { ok: false, sold: 0, reason: order.error };
  await matchOrders({ [symbol]: price }).catch(() => 0);
  return { ok: true, sold: qty };
}
