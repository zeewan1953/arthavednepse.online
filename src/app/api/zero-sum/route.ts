import { db } from "@/lib/db";
import { TRADING_DAYS } from "@/lib/trading-constants";
import { buildZeroSum, type ZeroSumRow } from "@/lib/zero-sum";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/zero-sum?symbol=ADBL&period=1D
 *
 * Per-symbol zero-sum floorsheet from stored broker_daily_agg only.
 * Periods map to the last N stored trading days (same date set every
 * broker view uses): 1D, 1W, 1M, 3M, 6M, 9M, 1Y are accepted; 6M/9M/1Y
 * clamp to the stored days available and say so in `daysUsed`.
 * LTP is the latest stored price snapshot for the symbol (null = "—").
 */

const PERIOD_DAYS: Record<string, number> = {
  "1D": 1,
  "1W": 5,
  "1M": 22,
  "3M": 66,
  "6M": 132,
  "9M": 198,
  "1Y": 240,
};

function isValidSymbol(s: string): boolean {
  return /^[A-Z0-9][A-Z0-9.\-]{0,19}$/.test(s);
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const symbol = (url.searchParams.get("symbol") ?? "").toUpperCase().trim();
  const period = (url.searchParams.get("period") ?? "1D").toUpperCase();
  if (!isValidSymbol(symbol)) {
    return Response.json({ s: "error", error: "Pass ?symbol=ADBL" }, { status: 400 });
  }
  const nDays = PERIOD_DAYS[period] ?? TRADING_DAYS["1D"];

  try {
    const dateRows = await db.execute(
      "SELECT DISTINCT tradeDate FROM broker_daily_agg ORDER BY tradeDate DESC",
    );
    const storedDates = dateRows.rows.map((r: any) => String(r.tradeDate));
    const rangeDates = storedDates.slice(0, Math.min(nDays, storedDates.length));

    if (!rangeDates.length) {
      return Response.json({
        s: "pending",
        symbol,
        period,
        holding: [],
        release: [],
        totalBuyQty: 0,
        totalSellQty: 0,
        message: "No verified broker data stored yet. It saves daily at 3:10 PM NPT.",
      });
    }

    const placeholders = rangeDates.map(() => "?").join(",");
    const [rowsRes, ltpRes] = await Promise.all([
      db.execute({
        sql: `SELECT brokerId, SUM(buyQty) AS buyQty, SUM(buyAmt) AS buyAmt, SUM(sellQty) AS sellQty, SUM(sellAmt) AS sellAmt FROM broker_daily_agg WHERE stockSymbol = ? AND tradeDate IN (${placeholders}) GROUP BY brokerId`,
        args: [symbol, ...rangeDates],
      }),
      db
        .execute({
          sql: "SELECT lastTradedPrice FROM stock_price_snapshot WHERE symbol = ? ORDER BY tradeDate DESC LIMIT 1",
          args: [symbol],
        })
        .catch(() => ({ rows: [] as any[] })),
    ]);

    const rawRows: ZeroSumRow[] = rowsRes.rows.map((r: any) => ({
      brokerId: String(r.brokerId ?? ""),
      buyQty: Number(r.buyQty ?? 0),
      buyAmt: Number(r.buyAmt ?? 0),
      sellQty: Number(r.sellQty ?? 0),
      sellAmt: Number(r.sellAmt ?? 0),
    }));

    const ltpRow: any = (ltpRes as any)?.rows?.[0];
    const ltp = ltpRow?.lastTradedPrice != null ? Number(ltpRow.lastTradedPrice) : null;

    const result = buildZeroSum(symbol, rawRows, {
      fromDate: rangeDates[rangeDates.length - 1],
      toDate: rangeDates[0],
      daysUsed: rangeDates.length,
      ltp,
    });

    return Response.json(
      { s: result.holding.length || result.release.length ? "ok" : "pending", period, ...result },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (e) {
    return Response.json(
      { s: "error", error: (e as Error)?.message ?? "Failed to load zero-sum floorsheet" },
      { status: 502 },
    );
  }
}
