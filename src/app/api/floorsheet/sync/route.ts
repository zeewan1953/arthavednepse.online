import { syncBrokerDailyOnce } from "@/lib/broker-daily-sync";

import { getAvailableDates, getFloorsheetCount } from "@/lib/db";

import type { NextRequest } from "next/server";



export const runtime = "nodejs";

export const dynamic = "force-dynamic";



/**

 * GET /api/floorsheet/sync — kept for compatibility, now delegates to

 * the single validated writer (syncBrokerDailyOnce). The old parallel

 * implementation capped pages at 30 (silent half-day bug) and wrote

 * without validation; both are gone. Auth: CRON_SECRET when set.

 */

function todayStr(): string {

  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kathmandu" });

}



export async function GET(req: NextRequest) {

  const secret = process.env.CRON_SECRET;

  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) {

    return Response.json({ error: "Unauthorized" }, { status: 401 });

  }

  try {

    const dateParam = req?.nextUrl?.searchParams?.get("date");

    const today = todayStr();

    if (dateParam && dateParam !== today) {

      return Response.json({

        error: "NEPSE floorsheet only returns the latest trading day; use /api/cron/broker-sync result dates for history",

        date: today,

        requested: dateParam,

      }, { status: 400 });

    }

    const result = await syncBrokerDailyOnce("floorsheet-sync-api");

    if (!result.ok) {

      return Response.json(

        { error: result.error ?? "Sync failed", date: result.date ?? today, skipped: result.skipped ?? false },

        { status: result.skipped ? 200 : 502 },

      );

    }

    const dates = await getAvailableDates();

    return Response.json({

      date: result.date,

      tradeCount: await getFloorsheetCount(result.date ?? today),

      syncedAt: Date.now(),

      dates,

    });

  } catch (e) {

    return Response.json({ error: (e as Error)?.message ?? "Sync failed" }, { status: 502 });

  }

}

