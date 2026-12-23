import { execute } from "@/lib/db";
import { getStock, isDataFresh } from "@/lib/atharv/interface";
import { getCandlesFromDb } from "@/lib/db";
import { acquireLock, renewLease, releaseLock, newRunId } from "./lock";
import { evaluateTransition } from "./transitions";
import { detectAmbiguity } from "./ambiguity";
import { idempotencyKey } from "./idempotency";
import { sellForExit } from "@/lib/paper-trading/auto-exit";
import { HEARTBEAT_MS } from "./lock";

export type WorkerResult = {
  runId: string;
  acquired: boolean;
  owner?: string;
  tradesChecked: number;
  eventsCreated: number;
  skippedStale: number;
  errors: string[];
  completedAt: number;
};

export async function runMonitorPass(workerId = "manual"): Promise<WorkerResult> {
  const runId = newRunId();
  const lock = await acquireLock(runId, workerId);
  if (!lock.acquired) {
    return { runId, acquired: false, owner: lock.owner, tradesChecked: 0, eventsCreated: 0, skippedStale: 0, errors: [], completedAt: Date.now() };
  }

  let tradesChecked = 0;
  let eventsCreated = 0;
  let skippedStale = 0;
  const errors: string[] = [];
  const heartbeatTimer = setInterval(() => { renewLease(runId).catch(() => {}); }, HEARTBEAT_MS);

  // Ensure Atharv market data is loaded in this process (serverless isolation).
  try {
    const { ensureAtharvData } = await import("@/lib/atharv/interface");
    await ensureAtharvData();
  } catch { /* ignore */ }

  try {
    const rows = await execute("SELECT * FROM paper_trade_plan WHERE lifecycle_status NOT IN ('CLOSED','EXPIRED','STOP_LOSS_HIT','INVALIDATED')");
    for (const r of rows.rows) {
      tradesChecked++;
      const plan = {
        tradeUid: String(r.trade_uid),
        symbol: String(r.symbol),
        entryPrice: Number(r.entry_price),
        entryZoneLow: r.entry_zone_low == null ? null : Number(r.entry_zone_low),
        entryZoneHigh: r.entry_zone_high == null ? null : Number(r.entry_zone_high),
        stopLossInitial: Number(r.stop_loss_initial),
        positionSize: Number(r.position_size ?? 0),
        stopLossCurrent: Number(r.stop_loss_current),
        breakEven: r.break_even == null ? null : Number(r.break_even),
        trailingStop: r.trailing_stop == null ? null : Number(r.trailing_stop),
        target1: r.target1 == null ? null : Number(r.target1),
        target2: r.target2 == null ? null : Number(r.target2),
        target3: r.target3 == null ? null : Number(r.target3),
        lifecycleStatus: String(r.lifecycle_status),
      };

      try {
        if (!isDataFresh()) { skippedStale++; continue; }
        const stock = getStock(plan.symbol);
        if (!stock || typeof stock.close !== "number") { skippedStale++; continue; }
        const price = stock.close;
        const dataTs = stock.timestamp;

        // Ambiguity check on last daily candle
        const candles = await getCandlesFromDb(plan.symbol, 1);
        if (candles.length) {
          const c = candles[candles.length - 1];
          const candle = { high: c.high, low: c.low, close: c.close, tradeDate: c.tradeDate };
          if (plan.target1 != null && detectAmbiguity(candle, plan.stopLossCurrent, plan.target1)) {
            const key = idempotencyKey(plan.tradeUid, "AMBIGUOUS", candle.tradeDate + ":T1");
            const exists = await execute("SELECT 1 FROM trade_lifecycle_event WHERE idempotency_key = ?", [key]);
            if (!exists.rows.length) {
              await execute(
                `INSERT INTO trade_lifecycle_event (trade_uid, idempotency_key, event_type, status, price, reason, candle_date, data_timestamp, created_at) VALUES (?, ?, 'AMBIGUOUS', ?, ?, ?, ?, ?, ?)`,
                [plan.tradeUid, key, plan.lifecycleStatus, price, "SL and target both touched in same candle", candle.tradeDate, dataTs, Date.now()],
              );
              eventsCreated++;
            }
          }
        }

        const transition = evaluateTransition(
          {
            entryPrice: plan.entryPrice,
            entryZoneLow: plan.entryZoneLow,
            entryZoneHigh: plan.entryZoneHigh,
            stopLossInitial: plan.stopLossInitial,
            stopLossCurrent: plan.stopLossCurrent,
            breakEven: plan.breakEven,
            trailingStop: plan.trailingStop,
            target1: plan.target1,
            target2: plan.target2,
            target3: plan.target3,
            lifecycleStatus: plan.lifecycleStatus,
          },
          price,
          false,
        );

        if (!transition) continue;

        const key = idempotencyKey(plan.tradeUid, transition.eventType as any, transition.eventType === "TRAILING_UPDATED" ? String(price) : undefined);
        const exists = await execute("SELECT 1 FROM trade_lifecycle_event WHERE idempotency_key = ?", [key]);
        if (exists.rows.length) continue; // already applied

        // Apply side effects + insert event in one transaction (sequential writes)
        const now = Date.now();
        // Update plan status
        let newSL = plan.stopLossCurrent;
        let newTrailing = plan.trailingStop;
        let newBreakEven = plan.breakEven;
        if (transition.eventType === "ENTRY_ACTIVATED") {
          // no SL change
        } else if (transition.eventType === "T1_HIT") {
          newBreakEven = plan.entryPrice;
          newSL = plan.entryPrice;
        } else if (transition.eventType === "BREAK_EVEN_APPLIED") {
          newSL = plan.breakEven ?? plan.entryPrice;
        } else if (transition.eventType === "TRAILING_UPDATED") {
          const risk = plan.entryPrice - plan.stopLossInitial;
          const candidate = price - risk;
          newTrailing = newTrailing == null ? candidate : Math.max(newTrailing, candidate);
          newSL = newTrailing;
        } else if (transition.eventType === "SL_HIT") {
          // closed handled by status
        }

        // An exit event must actually sell, not only change the status: a
        // target takes part of the position, a trailing stop or a stop loss
        // closes the rest. Buys stay pending positions until this sell books
        // the net profit or loss.
        if (["TARGET_1_HIT", "TARGET_2_HIT", "TARGET_3_HIT", "STOP_LOSS_HIT"].includes(transition.eventType)) {
          const exit = await sellForExit(
            plan.symbol,
            price,
            transition.eventType as "TARGET_1_HIT" | "TARGET_2_HIT" | "TARGET_3_HIT" | "STOP_LOSS_HIT",
            plan.positionSize || Number(r.position_size ?? 0),
          ).catch((e) => ({ ok: false, sold: 0, reason: String(e) }));
          if (!exit.ok) errors.push(`${plan.symbol}: exit ${transition.eventType} not sold (${exit.reason})`);
        }

        await execute(
          `UPDATE paper_trade_plan SET lifecycle_status = ?, stop_loss_current = ?, break_even = ?, trailing_stop = ?, data_timestamp = ?, data_source = ?, updated_at = ? WHERE trade_uid = ?`,
          [transition.newStatus, newSL, newBreakEven, newTrailing, dataTs, "atharv", now, plan.tradeUid],
        );
        await execute(
          `INSERT INTO trade_lifecycle_event (trade_uid, idempotency_key, event_type, status, price, reason, data_timestamp, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [plan.tradeUid, key, transition.eventType, transition.newStatus, price, transition.reason, dataTs, now],
        );
        eventsCreated++;
      } catch (e: any) {
        errors.push(`${plan.symbol}: ${e?.message ?? e}`);
      }
    }

    await execute(
      "UPDATE trade_monitor_run SET trades_checked = ?, events_created = ? WHERE run_id = ?",
      [tradesChecked, eventsCreated, runId],
    );
  } catch (e: any) {
    errors.push(`worker: ${e?.message ?? e}`);
  } finally {
    clearInterval(heartbeatTimer);
    await releaseLock(runId, errors.length ? "failed" : "completed", errors.join("; ") || undefined);
  }

  return { runId, acquired: true, tradesChecked, eventsCreated, skippedStale, errors, completedAt: Date.now() };
}
