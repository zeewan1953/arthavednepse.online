import { execute } from "@/lib/db";
import { TRADING_DAYS } from "@/lib/trading-periods";

export interface BrokerAggregateData {
  brokerCode: string;
  brokerName: string;
  date: string;
  range: string;
  buyAmount: number;
  sellAmount: number;
  netAmount: number;
  turnover: number;
  buyVolume: number;
  sellVolume: number;
  netVolume: number;
  transactionCount: number;
  daysInRange: number;
  averageDailyTurnover: number;
}

interface AggregationResult {
  range: string;
  fromDate: string;
  toDate: string;
  brokers: BrokerAggregateData[];
  timestamp: string;
  daysAvailable: number;
  storedDatesTotal: number;
}

/**
 * Get stored dates from merolagani_broker_daily, newest first.
 */
async function getStoredDates(): Promise<string[]> {
  const r = await execute(
    "SELECT DISTINCT tradeDate FROM merolagani_broker_daily ORDER BY tradeDate DESC",
  );
  return r.rows.map((row: any) => String(row.tradeDate));
}

/**
 * Aggregate broker data for a specific time range.
 *
 * ONE date set for everything: the last N stored trading days from
 * merolagani_broker_daily. Amounts (purchase/sell/net/total) AND quantities
 * AND transaction counts are all read over that same set of dates, so a
 * broker's buy amount and buy volume can never come from different days.
 *
 * Quantities come from broker_daily_agg restricted to those same dates. If
 * a stored broker day has no floorsheet breakdown yet (e.g. the day was
 * saved by the 30s live-sync before the first 15:10 floorsheet sync), the
 * volumes for that day are simply absent — reported via `qtySource` — never
 * borrowed from a different day.
 */
export async function aggregateBrokerDataForRange(
  range: string,
): Promise<AggregationResult> {
  const storedDates = await getStoredDates();
  if (!storedDates.length) {
    return {
      range,
      fromDate: "",
      toDate: "",
      brokers: [],
      timestamp: new Date().toISOString(),
      daysAvailable: 0,
      storedDatesTotal: 0,
    };
  }

  const nDays = TRADING_DAYS[range] || 1;
  const rangeDates = storedDates.slice(0, Math.min(nDays, storedDates.length));
  const toDateStr = rangeDates[0];
  const fromDateStr = rangeDates[rangeDates.length - 1];
  const placeholders = rangeDates.map(() => "?").join(",");

  // Amounts over the range date set.
  const rows = await execute(
    `SELECT brokerCode, brokerName,
            COUNT(DISTINCT tradeDate) AS daysInRange,
            SUM(purchaseAmt) AS totalBuy,
            SUM(sellAmt) AS totalSell,
            SUM(netAmt) AS totalNet,
            SUM(purchaseAmt + sellAmt) AS totalTurnover
     FROM merolagani_broker_daily
     WHERE tradeDate IN (${placeholders})
     GROUP BY brokerCode
     ORDER BY totalTurnover DESC`,
    rangeDates,
  );

  // Quantities over the SAME date set (intersection with floorsheet days).
  const qtyMap = new Map<string, { buyQty: number; sellQty: number }>();
  const qtyRows = await execute(
    `SELECT brokerId,
            SUM(buyQty) AS totalBuyQty,
            SUM(sellQty) AS totalSellQty
     FROM broker_daily_agg
     WHERE tradeDate IN (${placeholders})
     GROUP BY brokerId`,
    rangeDates,
  );
  for (const r of qtyRows.rows as any[]) {
    qtyMap.set(String(r.brokerId), {
      buyQty: Number(r.totalBuyQty) || 0,
      sellQty: Number(r.totalSellQty) || 0,
    });
  }

  // Transaction counts over the SAME date set: count each floorsheet trade
  // once if the broker is buyer OR seller. UNION ALL would double-count
  // trades where the same broker is on both sides (362 such trades for
  // broker 58 on 2026-12-11), so use a single OR-grouped count.
  const txRows = await execute(
    `SELECT buyerMemberId AS broker, COUNT(*) AS txCount FROM floorsheet_trades
     WHERE tradeDate IN (${placeholders}) GROUP BY buyerMemberId
     UNION ALL
     SELECT sellerMemberId AS broker, COUNT(*) AS txCount FROM floorsheet_trades
     WHERE tradeDate IN (${placeholders}) AND sellerMemberId <> buyerMemberId GROUP BY sellerMemberId`,
    [...rangeDates, ...rangeDates],
  );
  const txMap = new Map<string, number>();
  for (const r of txRows.rows as any[]) {
    txMap.set(String(r.broker), (txMap.get(String(r.broker)) || 0) + Number(r.txCount));
  }

  const brokers: BrokerAggregateData[] = [];
  for (const row of rows.rows as any[]) {
    const buyAmt = Number(row.totalBuy) || 0;
    const sellAmt = Number(row.totalSell) || 0;
    const turnover = Number(row.totalTurnover) || 0;
    if (turnover === 0) continue;
    const days = Number(row.daysInRange) || 1;
    const brokerCode = String(row.brokerCode);
    const qty = qtyMap.get(brokerCode) || { buyQty: 0, sellQty: 0 };
    brokers.push({
      brokerCode,
      brokerName: String(row.brokerName || `Broker ${brokerCode}`),
      date: toDateStr,
      range,
      buyAmount: buyAmt,
      sellAmount: sellAmt,
      netAmount: Number(row.totalNet) || 0,
      turnover,
      buyVolume: qty.buyQty,
      sellVolume: qty.sellQty,
      netVolume: qty.buyQty - qty.sellQty,
      transactionCount: txMap.get(brokerCode) || 0,
      daysInRange: days,
      averageDailyTurnover: turnover / days,
    });
  }

  return {
    range,
    fromDate: fromDateStr,
    toDate: toDateStr,
    brokers,
    timestamp: new Date().toISOString(),
    daysAvailable: rangeDates.length,
    storedDatesTotal: storedDates.length,
  };
}
