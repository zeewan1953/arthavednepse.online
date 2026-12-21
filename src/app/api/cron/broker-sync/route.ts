import { syncBrokerDailyOnce } from "@/lib/broker-daily-sync";
import type { NextRequest } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * GET /api/cron/broker-sync — daily broker sync at 3:10 PM NPT.
 *
 * Vercel cron: 09:25 UTC = 15:10 NPT (see vercel.json). Local PC:
 * src/instrumentation.ts calls the same syncBrokerDailyOnce() directly.
 * Protected by CRON_SECRET when set (same pattern as /api/cron/live-sync).
 *
 * What it does (see src/lib/broker-daily-sync.ts):
 *  1. Fetches the completed day's NEPSE floorsheet → floorsheet_trades +
 *     broker_daily_agg (replaces that date's rows, no duplicates).
 *  2. Fetches MeroLagani broker amounts → merolagani_broker_daily (upsert),
 *     cross-checked per broker against the floorsheet-derived amounts.
 *  3. Mirrors into data/broker_history.db (local only, best-effort).
 */
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const result = await syncBrokerDailyOnce("cron");
  return Response.json(
    { ...result, ts: Date.now() },
    { status: result.ok ? 200 : result.skipped ? 200 : 502 },
  );
}
