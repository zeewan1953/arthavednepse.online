import { execute } from "@/lib/db";
import { latestVerifiedBrokerDay, isValidDayParam } from "@/lib/broker-query";
import { buildFloorsheetLiveDay } from "@/lib/floorsheet-live";
import { cached } from "@/lib/nepse";
import type { NextRequest } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/floorsheet-live[?date=YYYY-MM-DD]
 *
 * Stored floorsheet contracts for the latest verified day (or ?date=).
 * DB-only: no live fetch on the request path. If no verified day exists,
 * the response says so explicitly instead of inventing rows.
 */
export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const dayParam = sp.get("date");
    if (dayParam !== null && !isValidDayParam(dayParam)) {
      return Response.json({ error: "Invalid date. Use YYYY-MM-DD." }, { status: 400 });
    }
    const payload = await cached(
      `floorsheet-live:${dayParam ?? ""}`,
      120_000,
      () => loadDay(dayParam),
    );
    return Response.json(payload, {
      headers: { "Cache-Control": "private, max-age=60, stale-while-revalidate=120" },
    });
  } catch (e) {
    return Response.json(
      { error: (e as Error)?.message ?? "Query failed" },
      { status: 502 },
    );
  }
}

async function loadDay(dayParam: string | null) {
  const date = dayParam ?? (await latestVerifiedBrokerDay());
  if (!date) {
    return {
      date: null,
      source: "database:floorsheet_trades",
      available: false,
      message:
        "No verified floorsheet day stored yet. It is saved daily at 3:10 PM NPT (or use Sync Now on the Broker Analysis page).",
      totalContracts: 0,
      scanned: 0,
      droppedInvalid: 0,
      totalQuantity: 0,
      totalAmount: 0,
      rows: [],
    };
  }
  const r = await execute(
    `SELECT tradeOrder, stockSymbol, buyerMemberId, sellerMemberId,
            contractQuantity, contractAmount
     FROM floorsheet_trades
     WHERE tradeDate = ?
     ORDER BY tradeOrder ASC`,
    [date],
  );
  const day = buildFloorsheetLiveDay(date, r.rows as unknown[]);
  return {
    ...day,
    available: day.totalContracts > 0,
    ...(day.totalContracts === 0
      ? { message: `No valid floorsheet contracts stored for ${date}.` }
      : {}),
  };
}
