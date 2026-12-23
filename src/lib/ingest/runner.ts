import "server-only";

/**
 * Ingest workers (separate from the MeroLagani live sync).
 *
 * Each feed has its own worker and its own timer. A worker fetches the feed,
 * normalises the rows, and upserts them into market_live with its source name.
 * The market gateway then reads that one table and pushes the changes, so the
 * dashboard, the chart and the per-source channels all see the same rows.
 *
 * A worker never runs two ticks at once and never queues ticks: a slow feed
 * simply skips the tick it missed.
 */

import { upsertMarketLive } from "@/lib/db";
import { isNepseMarketOpen } from "@/lib/market-hours";
import { marketWriteHappened } from "@/lib/gateway/notify";
import { fetchNepseAlphaLive, nepseAlphaEnabled } from "./nepsealpha";

export type WorkerStatus = {
  name: string;
  enabled: boolean;
  running: boolean;
  runs: number;
  writes: number;
  rows: number;
  lastRunAt: number;
  lastSuccessAt: number;
  lastError: string | null;
  blocked: boolean;
  lastStatus: number | null;
};

type Holder = typeof globalThis & {
  __nepseIngestWorkers?: Record<string, WorkerStatus>;
  __nepseIngestTimer?: ReturnType<typeof setInterval>;
  __nepseIngestBusy?: Record<string, boolean>;
};

const holder = globalThis as Holder;
const status = (holder.__nepseIngestWorkers ??= {});
const busy = (holder.__nepseIngestBusy ??= {});

function slot(name: string): WorkerStatus {
  return (status[name] ??= {
    name,
    enabled: false,
    running: false,
    runs: 0,
    writes: 0,
    rows: 0,
    lastRunAt: 0,
    lastSuccessAt: 0,
    lastError: null,
    blocked: false,
    lastStatus: null,
  });
}

export function getIngestStatus(): Record<string, WorkerStatus> {
  return { ...status };
}

/** One NEPSE Alpha tick: fetch, fix the shape, store with its source name. */
export async function runNepseAlphaOnce(reason = "timer"): Promise<WorkerStatus> {
  const s = slot("nepsealpha");
  s.enabled = nepseAlphaEnabled();
  s.running = true;
  s.lastRunAt = Date.now();
  if (busy.nepsealpha) {
    s.running = false;
    return { ...s };
  }
  busy.nepsealpha = true;
  try {
    if (!s.enabled) {
      s.lastError = "disabled (set NEPSEALPHA_ENABLED=1)";
      return { ...s };
    }
    const res = await fetchNepseAlphaLive();
    s.lastStatus = res.status;
    s.blocked = res.blocked;
    s.runs++;
    if (!res.ok || !res.rows.length) {
      s.lastError = res.errors.join("; ") || "no rows";
      return { ...s };
    }
    const saved = await upsertMarketLive(
      "nepsealpha",
      res.rows.map((r) => ({ ...r, tradeDate: res.tradeDate })),
      res.tradeDate,
    );
    s.rows = saved;
    s.writes += saved ? 1 : 0;
    s.lastSuccessAt = Date.now();
    s.lastError = null;
    // Tell the gateway at once, so the delta reaches every socket now.
    marketWriteHappened("nepsealpha");
    if (process.env.NODE_ENV !== "production") {
      console.debug(`[ingest] nepsealpha ${reason}: ${saved} rows in ${res.durationMs}ms`);
    }
    return { ...s };
  } catch (e) {
    s.lastError = (e as Error)?.message ?? "ingest failed";
    return { ...s };
  } finally {
    busy.nepsealpha = false;
    s.running = false;
  }
}

/**
 * Start the workers. One timer for all feeds: every tick asks each worker that
 * is due. Calls are skipped while the last call is still in flight.
 */
export function startIngestWorkers(): void {
  if (holder.__nepseIngestTimer || process.env.VERCEL) return;
  const enabled = nepseAlphaEnabled();
  slot("nepsealpha").enabled = enabled;
  if (!enabled) {
    slot("nepsealpha").lastError = "disabled (set NEPSEALPHA_ENABLED=1)";
    return;
  }
  const tick = () => {
    if (!isNepseMarketOpen()) return;
    if (busy.nepsealpha) return;
    void runNepseAlphaOnce("timer").catch(() => {});
  };
  setTimeout(tick, 4000).unref();
  holder.__nepseIngestTimer = setInterval(tick, 5000);
  holder.__nepseIngestTimer.unref();
}
