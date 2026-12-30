import { NextRequest } from "next/server";
import { accumulateTodayIntraday } from "@/lib/charting/intraday-accumulate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * GET /api/cron/intraday-accumulate
 *
 * Market-hours collection of today's real 1-minute candles for every stock and
 * index. Runs on its own scheduled trigger, so the intraday series no longer
 * depends on the heavier live-sync tick. Safe to call often: one run at a time
 * (the collector holds a lock) and every write is an upsert on (symbol, ts).
 */
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  const result = await accumulateTodayIntraday();
  return Response.json({ ok: !result.skipped, ...result, ts: Date.now() });
}
