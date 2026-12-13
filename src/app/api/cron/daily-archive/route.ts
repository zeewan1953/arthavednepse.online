import { NextRequest } from "next/server";
import { archiveDailyData } from "@/lib/archive";
import { getArchiveStats } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/cron/daily-archive
 * Saves today's real NEPSE index and stock values to the database.
 * Safe to call many times: every write is an upsert.
 */
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const result = await archiveDailyData();
  const stats = await getArchiveStats();
  return Response.json({ ...result, stats }, { status: result.ok ? 200 : 503 });
}
