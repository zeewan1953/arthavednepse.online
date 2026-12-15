import { db } from "@/lib/db";
import { TRADING_DAYS } from "@/lib/trading-constants";
import { buildBrokerAccumulation } from "@/lib/broker-accumulation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/broker-accumulation?range=1D|3D|1W|1M|3M
 *
 * ShareHub-style Broker Accumulation & Distribution from stored
 * broker_daily_agg only: per (stock, broker) over the last N stored
 * trading days — buy qty/amt + avg buy rate, sell qty/amt + avg sell rate,
 * net qty, accumulation % (net / buyQty), distribution % (net / sellQty).
 * LTP/change come from the latest stored price snapshot (null = "—").
 */

const PERIOD_DAYS: Record<string, number> = {
  "1D": 1,
  "3D": 3,
  "1W": 5,
  "1M": 22,
  "3M": 66,
};

type LtpMap = Map<string, { ltp: number | null; changePct: number | null }>;

async function loadLtp(symbols: string[]): Promise<LtpMap> {
  const map: LtpMap = new Map();
  if (!symbols.length) return map;
  try {
    const placeholders = symbols.map(() => "?").join(",");
    const res = await db.execute({
      sql: `SELECT symbol, lastTradedPrice, changePercent FROM stock_price_snapshot WHERE symbol IN (${placeholders})`,
      args: symbols,
    });
    for (const r of res.rows as any[]) {
      map.set(String(r.symbol), {
        ltp: r.lastTradedPrice != null ? Number(r.lastTradedPrice) : null,
        changePct: r.changePercent != null ? Number(r.changePercent) : null,
      });
    }
  } catch {
    // No snapshot table / column yet — LTP shows "—", rows still valid.
  }
  return map;
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const range = (url.searchParams.get("range") ?? "1D").toUpperCase();
  const nDays = PERIOD_DAYS[range] ?? TRADING_DAYS["1D"];

  try {
    const dateRows = await db.execute(
      "SELECT DISTINCT tradeDate FROM broker_daily_agg ORDER BY tradeDate DESC",
    );
    const storedDates = dateRows.rows.map((r: any) => String(r.tradeDate));
    const rangeDates = storedDates.slice(0, Math.min(nDays, storedDates.length));

    if (!rangeDates.length) {
      return Response.json(
        {
          s: "pending",
          range,
          accumulation: [],
          distribution: [],
          message: "No verified broker data stored yet. It saves daily at 3:10 PM NPT.",
        },
        { headers: { "cache-control": "no-store" } },
      );
    }

    const placeholders = rangeDates.map(() => "?").join(",");
    const res = await db.execute({
      sql: `SELECT stockSymbol AS symbol, brokerId, SUM(buyQty) AS buyQty, SUM(buyAmt) AS buyAmt, SUM(sellQty) AS sellQty, SUM(sellAmt) AS sellAmt
            FROM broker_daily_agg WHERE tradeDate IN (${placeholders})
            GROUP BY stockSymbol, brokerId`,
      args: rangeDates,
    });

    const raw = res.rows.map((r: any) => ({
      symbol: String(r.symbol ?? ""),
      brokerId: String(r.brokerId ?? ""),
      buyQty: Number(r.buyQty ?? 0),
      buyAmt: Number(r.buyAmt ?? 0),
      sellQty: Number(r.sellQty ?? 0),
      sellAmt: Number(r.sellAmt ?? 0),
    }));

    const { accumulation, distribution, droppedInvalid, aggBySymbol } = buildBrokerAccumulation(raw);
    const symbols = [...new Set(raw.map((r) => r.symbol).filter(Boolean))];
    const ltpMap = await loadLtp(symbols);

    const enrich = (rows: typeof accumulation) =>
      rows.map((r) => ({
        ...r,
        ltp: ltpMap.get(r.symbol)?.ltp ?? null,
        changePct: ltpMap.get(r.symbol)?.changePct ?? null,
        stockTotalBuyQty: aggBySymbol.get(r.symbol)?.totalBuyQty ?? 0,
        stockTotalSellQty: aggBySymbol.get(r.symbol)?.totalSellQty ?? 0,
      }));

    return Response.json(
      {
        s: accumulation.length || distribution.length ? "ok" : "pending",
        range,
        fromDate: rangeDates[rangeDates.length - 1],
        toDate: rangeDates[0],
        daysUsed: rangeDates.length,
        accumulation: enrich(accumulation),
        distribution: enrich(distribution),
        droppedInvalid,
        accumulationCount: accumulation.length,
        distributionCount: distribution.length,
        topAccumNetQty: accumulation[0]?.netQty ?? 0,
        topDistNetQty: distribution[0]?.netQty ?? 0,
      },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (e) {
    return Response.json(
      { s: "error", error: (e as Error)?.message ?? "Failed to load broker accumulation" },
      { status: 502, headers: { "cache-control": "no-store" } },
    );
  }
}
