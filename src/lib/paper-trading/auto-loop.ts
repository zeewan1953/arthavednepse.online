import "server-only";

/**
 * Automatic paper-trading cycle.
 *
 * Nothing here is triggered by a person. While the NEPSE market is open the
 * loop repeats one cycle at a time:
 *
 *   1. setups that formed in the scan engine become PENDING orders
 *      (`autoCreatePaperOrders` only acts on confirmed plans),
 *   2. the agreement engine (EMA Momentum + Volume Zone Master) opens a plan
 *      with an ATR stop and ATR targets,
 *   3. the monitor trails the stop and sells when a target or the trail hits.
 *
 * Loop control: one cycle at a time. A slow cycle makes the next tick skip.
 */

import { isNepseMarketOpen } from "@/lib/market-hours";
import { autoCreatePaperOrders } from "@/lib/monitoring/auto-execute";
import { runMonitorPass } from "@/lib/monitoring/worker";

type Holder = typeof globalThis & {
  __autoTraderTimer?: ReturnType<typeof setInterval>;
  __autoTraderBusy?: boolean;
  __autoTraderTicks?: number;
};

const holder = globalThis as Holder;

const CYCLE_MS = 60_000;
/** The full agreement scan is heavy, so it runs every fifth cycle (5 min). */
const SCAN_EVERY_N_CYCLES = 5;

async function callSelf(path: string): Promise<unknown> {
  const base = process.env.NEXT_PUBLIC_BASE_URL || `http://127.0.0.1:${process.env.PORT || 3000}`;
  const res = await fetch(`${base}${path}`, {
    cache: "no-store",
    headers: {
      "x-internal-call": "auto-trader",
      ...(process.env.CRON_SECRET ? { authorization: `Bearer ${process.env.CRON_SECRET}` } : {}),
    },
  });
  return res.json().catch(() => null);
}

export type AutoCycleResult = {
  skipped?: boolean;
  ordersCreated: number;
  consensusRan: boolean;
  plansChecked: number;
  events: number;
  errors: string[];
};

export async function runAutoCycleOnce(): Promise<AutoCycleResult> {
  const empty: AutoCycleResult = { ordersCreated: 0, consensusRan: false, plansChecked: 0, events: 0, errors: [] };
  if (holder.__autoTraderBusy) return { ...empty, skipped: true };
  holder.__autoTraderBusy = true;
  holder.__autoTraderTicks = (holder.__autoTraderTicks ?? 0) + 1;
  const runConsensus = (holder.__autoTraderTicks - 1) % SCAN_EVERY_N_CYCLES === 0;

  try {
    // 1. Confirmed setups become pending orders.
    const created = await autoCreatePaperOrders().catch(() => ({ plansChecked: 0, ordersCreated: 0, rejected: [] }));
    empty.ordersCreated = created.ordersCreated;
    empty.plansChecked = created.plansChecked;
    for (const r of created.rejected) empty.errors.push(`${r.symbol}: ${r.reason}`);

    // 2. Agreement gate opens new plans (ATR stop and ATR targets).
    if (runConsensus) {
      const res = (await callSelf("/api/cron/auto-trade?force=1").catch(() => null)) as
        | { ok?: boolean; skipped?: string; error?: string }
        | null;
      empty.consensusRan = !!res?.ok && !res?.skipped;
      if (res?.error) empty.errors.push(`consensus: ${res.error}`);
    }

    // 3. Targets, break-even and the trailing stop. Exits are sold here.
    const monitor = await runMonitorPass("auto-loop").catch((e) => ({ tradesChecked: 0, eventsCreated: 0, errors: [String(e)] }));
    empty.plansChecked = Math.max(empty.plansChecked, monitor.tradesChecked);
    empty.events = monitor.eventsCreated;
    for (const e of monitor.errors ?? []) empty.errors.push(e);

    return empty;
  } finally {
    holder.__autoTraderBusy = false;
  }
}

/** Start the automatic loop. Idempotent, off on serverless hosts. */
export function startAutoTrading(): void {
  if (process.env.VERCEL === "1" || holder.__autoTraderTimer) return;
  const tick = () => {
    if (!isNepseMarketOpen()) return;
    void runAutoCycleOnce().catch(() => {});
  };
  console.log(`[auto-trader] automatic cycle armed (every ${CYCLE_MS / 1000}s while the market is open)`);
  setTimeout(tick, 30_000).unref();
  holder.__autoTraderTimer = setInterval(tick, CYCLE_MS);
  holder.__autoTraderTimer.unref();
}
