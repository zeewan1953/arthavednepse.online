import { NextResponse } from "next/server";
import { execute } from "@/lib/db";
import { scanUniverse } from "@/lib/scanner/universe";
import { autoCreatePaperOrders } from "@/lib/monitoring/auto-execute";
import { runMonitorPass } from "@/lib/monitoring/worker";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

function auth(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return true; // dev
  const h = req.headers.get("authorization");
  const v = req.headers.get("x-vercel-cron");
  return h === `Bearer ${secret}` || v === "1";
}

export async function GET(req: Request) {
  if (!auth(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  // lock
  const lockKey = "scan_execute_lock";
  const now = Date.now();
  const lease = 10 * 60 * 1000;
  const existing = await execute("SELECT lease_expires_at FROM trade_monitor_lock WHERE lock_key = ?", [lockKey]);
  if (existing.rows.length && Number(existing.rows[0].lease_expires_at) > now) {
    return NextResponse.json({ acquired: false, reason: "locked" });
  }
  await execute(
    "INSERT INTO trade_monitor_lock (lock_key, owner_run_id, lease_expires_at, heartbeat_at) VALUES (?,?,?,?) ON CONFLICT(lock_key) DO UPDATE SET owner_run_id=excluded.owner_run_id, lease_expires_at=excluded.lease_expires_at, heartbeat_at=excluded.heartbeat_at",
    [lockKey, crypto.randomUUID(), now + lease, now],
  );

  try {
    const scan = await scanUniverse();
    const auto = await autoCreatePaperOrders();
    const monitor = await runMonitorPass("cron");
    return NextResponse.json({ scan, auto, monitor });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message ?? String(e) }, { status: 500 });
  } finally {
    await execute("DELETE FROM trade_monitor_lock WHERE lock_key = ?", [lockKey]).catch(() => {});
  }
}
