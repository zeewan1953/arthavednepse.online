import { NextResponse } from "next/server";

import { fetchMeroLaganiSummary } from "@/lib/merolagani";

export const runtime = "nodejs";

export const dynamic = "force-dynamic";

// Use REAL MeroLagani data which includes:

// - Stock data (353 stocks with real prices, volumes, turnover)

// - Broker data (broker purchase, sell, net amounts)

// - Market summary (total turnover, quantity, transactions)

const CACHE_HEADERS = { "Cache-Control": "private, max-age=60, stale-while-revalidate=120" };

export async function GET() {

  try {

    console.log("[merolagani-broker] Fetching live market data...");

    // 60s SWR cache: the external feed is hit at most once a minute,

    // not on every page load. Stale value is served while refreshing.

    const { cached } = await import("@/lib/nepse");

    const mero = await cached("merolagani:summary", 60_000, async () => {

      const fresh = await fetchMeroLaganiSummary();

      return fresh ?? null;

    });

    if (!mero) {

      return NextResponse.json({

        success: false,

        error: "MeroLagani API unavailable"

      }, { status: 503 });

    }

    // Get real stock data

    const stocks = mero.stock?.detail || [];

    const stockCount = stocks.length;

    // Get real broker data from MeroLagani

    const brokers = mero.broker?.detail || [];

    const brokerCount = brokers.length;

    // Get market summary

    const overall = mero.overall || {};

    const totalTurnover = parseFloat(overall.t || "0");

    const totalQuantity = parseFloat(overall.q || "0");

    const totalTransactions = parseFloat(overall.tn || "0");

    const scripsTraded = parseFloat(overall.st || "0");

    // Process broker data - REAL amounts from MeroLagani, then run

    // through the shared validator: net/total are RECOMPUTED from

    // purchase/sell (the feed's own net/total are never trusted) and

    // invalid rows (negative, empty code, zero total) are dropped.

    const { cleanBrokerTotals } = await import("@/lib/broker-validate");

    const cleaned = cleanBrokerTotals(brokers.map((b: any) => ({

      brokerCode: b?.b,

      brokerName: b?.n,

      purchaseAmt: b?.p,

      sellAmt: b?.s,

      totalAmt: b?.t,

    }))).rows;

    const brokerData = cleaned.map(b => {

      const purchase = b.purchaseAmt;

      const sell = b.sellAmt;

      const net = b.netAmt;

      const total = b.totalAmt;

      return {

        broker: b.brokerCode,

        name: b.brokerName,

        purchase,

        sell,

        net,

        total,

        // Calculate percentages

        purchasePercent: total > 0 ? (purchase / total * 100) : 0,

        sellPercent: total > 0 ? (sell / total * 100) : 0,

        // Quantities are NOT estimated. MeroLagani gives amounts only;

        // real qty comes from the floorsheet DB (/api/broker-daily-summary

        // join). null here means "no verified quantity" — never invented.

        buyQty: null as number | null,

        sellQty: null as number | null,

        qtyNote: "amounts only from this source; qty from floorsheet DB"

      };

    }).filter(b => b.broker && b.broker.length > 0)

      .sort((a, b) => Math.abs(b.net) - Math.abs(a.net));

    // Get stock-level data for each broker

    const stockData = stocks.map(s => ({

      symbol: s.s,

      ltp: s.lp,

      change: s.c,

      quantity: s.q,

      turnover: s.lp * s.q

    })).filter(s => s.quantity > 0);

    // Calculate market stats

    const totalBrokerPurchase = brokerData.reduce((sum, b) => sum + b.purchase, 0);

    const totalBrokerSell = brokerData.reduce((sum, b) => sum + b.sell, 0);

    const totalBrokerNet = brokerData.reduce((sum, b) => sum + b.net, 0);

    return NextResponse.json({

      success: true,

      source: "MeroLagani Live Market Data",

      dataQuality: "REAL - Not Estimated",

      fetchedAt: new Date().toISOString(),

      marketDate: overall.d || "",

      marketStatus: mero.mt || "unknown",

      // Market Summary

      marketSummary: {

        totalTurnover,

        totalQuantity,

        totalTransactions,

        scripsTraded,

        totalBrokerPurchase,

        totalBrokerSell,

        totalBrokerNet

      },

      // Real Broker Data (from MeroLagani)

      brokerCount,

      brokers: brokerData,

      // Real Stock Data (from MeroLagani)  

      stockCount,

      stocks: stockData.slice(0, 50), // Top 50 stocks by volume

      // Top brokers by different metrics

      topBuyers: [...brokerData].sort((a, b) => b.purchase - a.purchase).slice(0, 10),

      topSellers: [...brokerData].sort((a, b) => b.sell - a.sell).slice(0, 10),

      topNetPositive: [...brokerData].filter(b => b.net > 0).sort((a, b) => b.net - a.net).slice(0, 10),

      topNetNegative: [...brokerData].filter(b => b.net < 0).sort((a, b) => a.net - b.net).slice(0, 10),

      // Top stocks by turnover

      topStocks: stockData

        .sort((a, b) => b.turnover - a.turnover)

        .slice(0, 20)

    }, { headers: CACHE_HEADERS });

  } catch (err) {

    console.error("[merolagani-broker] Error:", err);

    return NextResponse.json({

      success: false,

      error: "Failed to fetch broker data",

      details: String(err)

    }, { status: 500 });

  }

}
