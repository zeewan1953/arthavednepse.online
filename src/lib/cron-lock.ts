import { db } from "@/lib/db";

const LOCK_KEY = "cron-global";
const LEASE_MS = 120_000; // 2 minutes

export async function acquireCronLock(runId: string): Promise<boolean> {
  const now = Date.now();
  const expires = now + LEASE_MS;
  try {
    const result = await db.execute({
      sql: `INSERT INTO trade_monitor_lock (lock_key, owner_run_id, lease_expires_at, heartbeat_at)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(lock_key) DO UPDATE SET
              owner_run_id = excluded.owner_run_id,
              lease_expires_at = excluded.lease_expires_at,
              heartbeat_at = excluded.heartbeat_at
            WHERE trade_monitor_lock.lease_expires_at < ?`,
      args: [LOCK_KEY, runId, expires, now, now],
    });
    return (result.rowsAffected ?? 0) > 0;
  } catch {
    return false;
  }
}

export async function releaseCronLock(runId: string): Promise<void> {
  try {
    await db.execute({
      sql: `DELETE FROM trade_monitor_lock WHERE lock_key = ? AND owner_run_id = ?`,
      args: [LOCK_KEY, runId],
    });
  } catch {
    // best effort
  }
}
