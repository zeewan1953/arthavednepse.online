import "server-only";

/**
 * Pending-order execution loop.
 *
 * Every order sits in `paper_order` as PENDING with its date, quantity and
 * limit price. This loop only does one thing: when the live (floorsheet) LTP
 * matches a pending price, the order is filled by `matchOrders`. A filled buy
 * becomes a holding (a pending position). It does not enter trade history
 * until it is sold and the net profit or loss (after commission) is booked.
 *
 * Loop control: one run at a time. A slow run makes the next tick skip, so
 * runs never overlap and never pile up.
 */

import { isNepseMarketOpen } from "@/lib/market-hours";
import { expireStaleOrders, matchOrders, resolveLtpMap } from "./matcher";

type Holder = typeof globalThis & {
  __paperExecTimer?: ReturnType<typeof setInterval>;
  __paperExecBusy?: boolean;
};

const holder = globalThis as Holder;

export type ExecutionResult = { filled: number; expired: number; skipped?: boolean };

export async function runExecutionOnce(): Promise<ExecutionResult> {
  if (holder.__paperExecBusy) return { filled: 0, expired: 0, skipped: true };
  holder.__paperExecBusy = true;
  try {
    const expired = await expireStaleOrders().catch(() => 0);
    const ltp = await resolveLtpMap().catch(() => ({}));
    const filled = Object.keys(ltp).length ? await matchOrders(ltp).catch(() => 0) : 0;
    return { filled, expired };
  } finally {
    holder.__paperExecBusy = false;
  }
}

/** Start the loop (idempotent, off on serverless and outside market hours). */
export function startPaperExecution(): void {
  if (process.env.VERCEL === "1" || holder.__paperExecTimer) return;
  const tick = () => {
    if (!isNepseMarketOpen()) return;
    void runExecutionOnce().catch(() => {});
  };
  setTimeout(tick, 15_000).unref();
  holder.__paperExecTimer = setInterval(tick, 20_000);
  holder.__paperExecTimer.unref();
}
