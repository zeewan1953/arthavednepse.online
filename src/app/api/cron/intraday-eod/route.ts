import { NextRequest } from "next/server";
import { persistEodIntraday } from "@/lib/charting/intraday-eod";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * GET /api/cron/intraday-eod
 * End-of-day job: persist today's 1-minute bars to intraday_candles.
 * Safe to call many times (upsert). Runs only on trading days after 15:00 NPT.
 */
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  const force = req.nextUrl.searchParams.get("force") === "1";
  const result = await persistEodIntraday(force);
  return Response.json({ ...result, ts: Date.now() }, { status: result.ok ? 200 : 502 });
}
