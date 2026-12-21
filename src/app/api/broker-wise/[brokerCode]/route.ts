import "server-only";
import { execute } from "@/lib/db";
import { computeNetFlowStreak } from "@/lib/broker_flow_analytics";
import { TRADING_DAYS } from "@/lib/trading-periods";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Broker-wise daily history + range totals, DB-only.
 *
 * Dates come from the stored trading days in merolagani_broker_daily (newest
 * first); the range takes the last N stored days. No calendar-day guessing:
 * if only 1 day is stored, every range shows that 1 real day and reports
 * daysAvailable/tradingDaysReturned honestly instead of inventing days.
 */
export async function GET(
  req: Request,
  { params }: { params: Promise<{ brokerCode: string }> },
) {
  try {
    const { brokerCode } = await params;
    const sp = new URL(req.url).searchParams;
    const range = sp.get("range") || "1D";

    const nTradingDays = TRADING_DAYS[range];
    if (!nTradingDays) {
      return Response.json({ brokerCode, error: `Invalid range: ${range}` }, { status: 400 });
    }

    const dateRows = await execute(
      "SELECT DISTINCT tradeDate FROM merolagani_broker_daily ORDER BY tradeDate DESC",
    );
    const storedDates = dateRows.rows.map((r: any) => String(r.tradeDate));

    if (!storedDates.length) {
      return Response.json({ brokerCode, error: "No dates available" }, { status: 404 });
    }

    const rangeDates = storedDates.slice(0, Math.min(nTradingDays, storedDates.length));
    const placeholders = rangeDates.map(() => "?").join(",");

    const rows = await execute(
      `SELECT tradeDate, purchaseAmt, sellAmt, netAmt, totalAmt, brokerName
       FROM merolagani_broker_daily
       WHERE brokerCode = ? AND tradeDate IN (${placeholders})
       ORDER BY tradeDate ASC`,
      [brokerCode, ...rangeDates],
    );

    if (!rows.rows.length) {
      return Response.json({ brokerCode, error: "No data for this broker" }, { status: 404 });
    }

    const history = rows.rows.map((r: any) => ({
      tradeDate: String(r.tradeDate),
      purchaseAmt: Number(r.purchaseAmt),
      sellAmt: Number(r.sellAmt),
      netAmt: Number(r.netAmt),
      totalAmt: Number(r.totalAmt),
    }));

    const brokerName = String(rows.rows[0].brokerName || "");
    const daysAvailable = history.length;
    const currentStreak = computeNetFlowStreak(history);
    const rollingNetFlow = history.reduce((a: number, r: any) => a + r.netAmt, 0);

    const totals = history.reduce(
      (a: { buyAmount: number; sellAmount: number; netAmount: number; turnover: number }, r: any) => {
        a.buyAmount += Number(r.purchaseAmt);
        a.sellAmount += Number(r.sellAmt);
        a.netAmount += Number(r.netAmt);
        a.turnover += Number(r.totalAmt);
        return a;
      },
      { buyAmount: 0, sellAmount: 0, netAmount: 0, turnover: 0 },
    );

    return Response.json({
      brokerCode,
      brokerName,
      daysAvailable,
      tradingDaysRequested: nTradingDays,
      tradingDaysReturned: daysAvailable,
      fromDate: history[0].tradeDate,
      toDate: history[history.length - 1].tradeDate,
      storedDatesTotal: storedDates.length,
      resolution: "stored",
      history,
      totals,
      currentStreak,
      rollingNetFlow,
      source: "merolagani_broker_daily",
    });
  } catch (e) {
    return Response.json({ error: (e as Error)?.message ?? "Failed" }, { status: 502 });
  }
}
