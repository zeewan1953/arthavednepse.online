import { NextRequest, NextResponse } from "next/server";
import { aggregateBrokerDataForRange } from "@/lib/broker-data-aggregator";
import { TRADING_DAYS } from "@/lib/trading-periods";
import { cached } from "@/lib/nepse";

const VALID_RANGES = new Set(Object.keys(TRADING_DAYS));

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function mapBroker(b: any) {
  return {
    brokerCode: b.brokerCode,
    brokerName: b.brokerName,
    buyAmount: b.buyAmount,
    sellAmount: b.sellAmount,
    netAmount: b.netAmount,
    turnover: b.turnover,
    buyVolume: b.buyVolume,
    sellVolume: b.sellVolume,
    netVolume: b.netVolume,
    transactionCount: b.transactionCount,
    daysActive: b.daysInRange,
    avgDaily: b.averageDailyTurnover,
  };
}

async function loadBrokerPerformance(range: string) {
  const data = await aggregateBrokerDataForRange(range);
  if (data.brokers && data.brokers.length > 0) {
    const marketTurnover = data.brokers.reduce((sum: number, b: any) => sum + b.turnover, 0);
    const totalTransactions = data.brokers.reduce((sum: number, b: any) => sum + b.transactionCount, 0);
    const avgNetFlow = data.brokers.length > 0
      ? data.brokers.reduce((sum: number, b: any) => sum + b.netAmount, 0) / data.brokers.length
      : 0;
    const topBrokerBuy = [...data.brokers].sort((a: any, b: any) => b.buyAmount - a.buyAmount)[0];
    const topBrokerSell = [...data.brokers].sort((a: any, b: any) => b.sellAmount - a.sellAmount)[0];

    return {
      range,
      fromDate: data.fromDate,
      toDate: data.toDate,
      brokers: data.brokers.map(mapBroker),
      marketTurnover,
      totalTransactions,
      avgNetFlow,
      topBrokerBuy: topBrokerBuy ? mapBroker(topBrokerBuy) : null,
      topBrokerSell: topBrokerSell ? mapBroker(topBrokerSell) : null,
      brokerCount: data.brokers.length,
      daysAvailable: data.daysAvailable,
      storedDatesTotal: data.storedDatesTotal,
      timestamp: new Date().toISOString(),
      source: "merolagani_db",
    };
  }

  return {
    range,
    fromDate: data.fromDate,
    toDate: data.toDate,
    brokers: [],
    marketTurnover: 0,
    totalTransactions: 0,
    avgNetFlow: 0,
    topBrokerBuy: null,
    topBrokerSell: null,
    brokerCount: 0,
    daysAvailable: data.daysAvailable,
    storedDatesTotal: data.storedDatesTotal,
    timestamp: new Date().toISOString(),
    empty: true,
    error: "Broker performance data unavailable",
  };
}

export async function GET(req: NextRequest) {
  try {
    const range = req.nextUrl.searchParams.get("range") || "1D";

    if (!VALID_RANGES.has(range)) {
      return NextResponse.json({ error: "Invalid range" }, { status: 400 });
    }

    // Historical ranges change at most once a day (15:10 sync): serve
    // repeat requests from the SWR cache (5 min) keyed by range.
    const payload = await cached(
      `broker-performance:${range}`,
      300_000,
      () => loadBrokerPerformance(range),
    );
    return NextResponse.json(payload);
  } catch (error) {
    console.error("Broker performance error:", error);
    return NextResponse.json({
      range: req.nextUrl.searchParams.get("range") || "1D",
      fromDate: "",
      toDate: "",
      brokers: [],
      marketTurnover: 0,
      totalTransactions: 0,
      avgNetFlow: 0,
      topBrokerBuy: null,
      topBrokerSell: null,
      brokerCount: 0,
      daysAvailable: 0,
      storedDatesTotal: 0,
      timestamp: new Date().toISOString(),
      empty: true,
      error: "Broker performance data unavailable",
    });
  }
}
