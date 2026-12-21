import { brokerDailySummary, brokerStockActivity } from "@/lib/broker_history/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/broker-history/activity?symbol=NABIL&date=YYYY-MM-DD
 * Without symbol: daily broker summaries for the latest date.
 * With symbol: broker buy/sell activity for that stock.
 */
export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const symbol = url.searchParams.get("symbol")?.toUpperCase() ?? undefined;
    const date = url.searchParams.get("date") ?? undefined;
    const data = symbol ? await brokerStockActivity(symbol, date) : await brokerDailySummary(date);
    return Response.json({ symbol: symbol ?? null, ...data });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
