import { execute } from "@/lib/db";
import { randomUUID } from "node:crypto";

const LEASE_MS = 5 * 60 * 1000;
const HEARTBEAT_MS = 30 * 1000;

export function newRunId() { return randomUUID(); }

export async function acquireLock(runId: string, workerId: string): Promise<{ acquired: boolean; owner?: string }> {
  const now = Date.now();
  const rows = await execute("SELECT owner_run_id, lease_expires_at FROM trade_monitor_lock WHERE lock_key = 'singleton'");
  if (rows.rows.length) {
    const owner = String(rows.rows[0].owner_run_id);
    const expires = Number(rows.rows[0].lease_expires_at);
    if (expires > now && owner !== runId) {
      return { acquired: false, owner };
    }
  }
  // Upsert lock
  await execute(
    `INSERT INTO trade_monitor_lock (lock_key, owner_run_id, lease_expires_at, heartbeat_at)
     VALUES ('singleton', ?, ?, ?)
     ON CONFLICT(lock_key) DO UPDATE SET owner_run_id=excluded.owner_run_id, lease_expires_at=excluded.lease_expires_at, heartbeat_at=excluded.heartbeat_at`,
    [runId, now + LEASE_MS, now],
  );
  // Verify ownership (guard against race)
  const check = await execute("SELECT owner_run_id FROM trade_monitor_lock WHERE lock_key='singleton'");
  if (String(check.rows[0]?.owner_run_id) !== runId) {
    return { acquired: false, owner: String(check.rows[0]?.owner_run_id) };
  }
  await execute(
    `INSERT INTO trade_monitor_run (run_id, worker_id, started_at, heartbeat_at, lease_expires_at, status)
     VALUES (?, ?, ?, ?, ?, 'running')`,
    [runId, workerId, now, now, now + LEASE_MS],
  );
  return { acquired: true };
}

export async function renewLease(runId: string): Promise<boolean> {
  const now = Date.now();
  const r = await execute(
    `UPDATE trade_monitor_lock SET lease_expires_at = ?, heartbeat_at = ?
     WHERE lock_key='singleton' AND owner_run_id = ?`,
    [now + LEASE_MS, now, runId],
  );
  if ((r.rowsAffected ?? 0) === 0) return false;
  await execute(
    `UPDATE trade_monitor_run SET heartbeat_at = ?, lease_expires_at = ? WHERE run_id = ? AND status='running'`,
    [now, now + LEASE_MS, runId],
  );
  return true;
}

export async function releaseLock(runId: string, status: "completed" | "failed", error?: string): Promise<void> {
  const now = Date.now();
  await execute(
    `UPDATE trade_monitor_lock SET lease_expires_at = 0 WHERE lock_key='singleton' AND owner_run_id = ?`,
    [runId],
  );
  await execute(
    `UPDATE trade_monitor_run SET status = ?, completed_at = ?, error = ? WHERE run_id = ?`,
    [status, now, error ?? null, runId],
  );
}

export { LEASE_MS, HEARTBEAT_MS };
