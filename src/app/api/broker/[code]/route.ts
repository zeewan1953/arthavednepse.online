import { db } from "@/lib/db";
import { TRADING_DAYS } from "@/lib/trading-periods";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const VALID_RANGES = new Set(Object.keys(TRADING_DAYS));

type Row = { symbol: string; name: string; buyQty: number; buyAmt: number; sellQty: number; sellAmt: number };

function normalizeDbRow(row: any): Row {
  return {
    symbol: String(row.stockSymbol || ""),
    name: String(row.name || row.stockSymbol || ""),
    buyQty: Number(row.buyQty || 0),
    buyAmt: Number(row.buyAmt || 0),
    sellQty: Number(row.sellQty || 0),
    sellAmt: Number(row.sellAmt || 0),
  };
}

/**
 * Per-broker stock activity over a range, DB-only.
 *
 * Dates are the last N *stored* trading days in broker_daily_agg — the same
 * date set every other broker view uses. Previously this route computed
 * calendar trading days from today and silently fell back to scraping the
 * live NEPSE floorsheet, so multi-day ranges showed other days' data (or
 * nothing) while claiming to be a range total. The daily 15:10 sync keeps
 * broker_daily_agg current; this route never fetches upstream.
 */
export async function GET(req: Request, ctx: { params: Promise<{ code: string }> }) {
  const { code } = await ctx.params;
  const broker = Number(code);
  const url = new URL(req.url);
  const range = url.searchParams.get("range") || "1D";
  if (!broker) return Response.json({ error: "Invalid broker number" }, { status: 400 });
  if (!VALID_RANGES.has(range)) return Response.json({ error: `Invalid range: ${range}` }, { status: 400 });

  try {
    const dateRows = await db.execute(
      "SELECT DISTINCT tradeDate FROM broker_daily_agg ORDER BY tradeDate DESC",
    );
    const storedDates = dateRows.rows.map((r: any) => String(r.tradeDate));
    const nDays = TRADING_DAYS[range];
    const rangeDates = storedDates.slice(0, Math.min(nDays, storedDates.length));

    if (!rangeDates.length) {
      return Response.json({
        broker,
        stocks: [],
        totals: { buyAmt: 0, sellAmt: 0, netAmt: 0 },
        source: "database",
        available: false,
        range,
        message:
          "No floorsheet data stored yet. It is saved daily at 3:10 PM NPT (or use Sync Now on the Broker Analysis page).",
      });
    }

    const placeholders = rangeDates.map(() => "?").join(",");

    const dbRows = await db.execute({
      sql: `SELECT stockSymbol, MAX(stockSymbol) as name, SUM(buyQty) as buyQty, SUM(buyAmt) as buyAmt, SUM(sellQty) as sellQty, SUM(sellAmt) as sellAmt FROM broker_daily_agg WHERE brokerId = ? AND tradeDate IN (${placeholders}) GROUP BY stockSymbol ORDER BY SUM(buyAmt + sellAmt) DESC`,
      args: [String(broker), ...rangeDates],
    });

    const stocks = dbRows.rows.map(normalizeDbRow).map((r) => ({
      ...r,
      netQty: r.buyQty - r.sellQty,
      netAmt: r.buyAmt - r.sellAmt,
    }));
    const totals = stocks.reduce(
      (a, s) => ({ buyAmt: a.buyAmt + s.buyAmt, sellAmt: a.sellAmt + s.sellAmt }),
      { buyAmt: 0, sellAmt: 0 },
    );

    return Response.json({
      broker,
      stocks,
      totals: { ...totals, netAmt: totals.buyAmt - totals.sellAmt },
      source: "database",
      range,
      fromDate: rangeDates[rangeDates.length - 1],
      toDate: rangeDates[0],
      daysAvailable: rangeDates.length,
      storedDatesTotal: storedDates.length,
    });
  } catch (dbErr) {
    return Response.json({ error: (dbErr as Error)?.message ?? "Failed to load broker" }, { status: 502 });
  }
}
