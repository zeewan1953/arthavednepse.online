import { execute } from "@/lib/db";

import { TRADING_DAYS } from "@/lib/trading-periods";

import { cached } from "@/lib/nepse";

import type { NextRequest } from "next/server";

export const runtime = "nodejs";

export const dynamic = "force-dynamic";

const CACHE_HEADERS = { "Cache-Control": "private, max-age=60, stale-while-revalidate=120" };

/**

 * Stock-wise broker breakdown from the DB.

 *

 * DB-first, range-aware: reads broker_daily_agg over the last N *stored*

 * trading days (1D=1, 3D=3, 1W=5, 1M=22, 3M=66). Amount/quantity for every

 * day in the range come from the same stored date set — no calendar guessing

 * and no mixing of different days' data.

 *

 * `?live=true` is kept for backward compatibility but no longer fetches from

 * NEPSE on the request path: the 15:10 daily sync (and the manual Sync Now

 * button) keep the DB current, and the browser only reads the DB. If the DB

 * has no floorsheet day yet, the response says so explicitly instead of

 * falling back to a live fetch that would disagree with the stored history.

 */

export async function GET(req: NextRequest) {

  try {

    const sp = req.nextUrl.searchParams;

    const range = sp.get("range") || "1D";

    const nDays = TRADING_DAYS[range];

    if (!nDays) {

      return Response.json({ error: `Invalid range: ${range}` }, { status: 400 });

    }

    const dateParam = sp.get("date") || undefined;

    const symbol = sp.get("symbol") || undefined;

    // Historical range data changes at most once a day (15:10 sync): serve

    // repeat requests from the SWR cache (5 min) keyed by range/date/symbol.

    const payload = await cached(

      `fs-stock:${range}:${dateParam ?? ""}:${symbol ?? ""}`,

      300_000,

      () => loadFsStock({ range, nDays, dateParam, symbol }),

    );

    return Response.json(payload, { headers: CACHE_HEADERS });

  } catch (e) {

    return Response.json({ error: (e as Error)?.message ?? "Query failed" }, { status: 502 });

  }

}

async function loadFsStock({

  range,

  nDays,

  dateParam,

  symbol,

}: {

  range: string;

  nDays: number;

  dateParam?: string;

  symbol?: string;

}): Promise<any> {

  {

    // Stored trading days, newest first. This is the only date authority.

    const dateRows = await execute(

      "SELECT DISTINCT tradeDate FROM broker_daily_agg ORDER BY tradeDate DESC",

    );

    const storedDates = dateRows.rows.map((r: any) => String(r.tradeDate));

    if (!storedDates.length) {

      return {

        date: null,

        range,

        stocks: [],

        stockBrokers: {},

        source: "database",

        available: false,

        message:

          "No floorsheet data stored yet. It is saved daily at 3:10 PM NPT (or use Sync Now on the Broker Analysis page).",

      };

    }

    let rangeDates: string[];

    if (dateParam) {

      rangeDates = storedDates.includes(dateParam) ? [dateParam] : [];

    } else {

      rangeDates = storedDates.slice(0, Math.min(nDays, storedDates.length));

    }

    const fromDate = rangeDates.length ? rangeDates[rangeDates.length - 1] : null;

    const toDate = rangeDates.length ? rangeDates[0] : null;

    if (!rangeDates.length) {

      return {

        date: null,

        from: null,

        to: null,

        range,

        stocks: [],

        stockBrokers: {},

        source: "database",

        available: false,

        storedDates: storedDates.slice(0, 10),

        message: `No stored floorsheet data for ${dateParam}.`,

      };

    }

    const placeholders = rangeDates.map(() => "?").join(",");

    const args: unknown[] = [...rangeDates];

    let symbolClause = "";

    if (symbol) {

      symbolClause = " AND stockSymbol = ?";

      args.push(symbol);

    }

    const aggRows = await execute(

      `SELECT stockSymbol, brokerId,

              SUM(buyQty) AS buyQty, SUM(buyAmt) AS buyAmt,

              SUM(sellQty) AS sellQty, SUM(sellAmt) AS sellAmt

       FROM broker_daily_agg

       WHERE tradeDate IN (${placeholders})${symbolClause}

       GROUP BY stockSymbol, brokerId`,

      args as any,

    );

    // Security names from the floorsheet of the latest stored day in range.

    const nameRows = await execute(

      `SELECT DISTINCT stockSymbol, securityName FROM floorsheet_trades WHERE tradeDate = ?`,

      [toDate],

    );

    const names = new Map<string, string>();

    for (const r of nameRows.rows as any[]) names.set(String(r.stockSymbol), String(r.securityName));

    const stockMap = new Map<string, { symbol: string; name: string; qty: number; amount: number; trades: number }>();

    const brokerBreakdown = new Map<string, Map<string, { buyQty: number; buyAmt: number; sellQty: number; sellAmt: number }>>();

    for (const r of aggRows.rows as any[]) {

      const sym = String(r.stockSymbol);

      const buyer = String(r.brokerId);

      const buyQty = Number(r.buyQty) || 0;

      const buyAmt = Number(r.buyAmt) || 0;

      const sellQty = Number(r.sellQty) || 0;

      const sellAmt = Number(r.sellAmt) || 0;

      const st = stockMap.get(sym) ?? { symbol: sym, name: names.get(sym) ?? sym, qty: 0, amount: 0, trades: 0 };

      st.qty += buyQty; // buy-side qty; total traded qty adds sell side below

      st.amount += buyAmt;

      stockMap.set(sym, st);

      if (!brokerBreakdown.has(sym)) brokerBreakdown.set(sym, new Map());

      const bm = brokerBreakdown.get(sym)!;

      bm.set(buyer, { buyQty, buyAmt, sellQty, sellAmt });

    }

    // Trade counts per symbol over the same date set (from floorsheet_trades).

    const txRows = await execute(

      `SELECT stockSymbol, COUNT(*) AS n FROM floorsheet_trades

       WHERE tradeDate IN (${placeholders})${symbolClause}

       GROUP BY stockSymbol`,

      args as any,

    );

    const txMap = new Map<string, number>();

    for (const r of txRows.rows as any[]) txMap.set(String(r.stockSymbol), Number(r.n) || 0);

    // Total traded qty/amount for a stock = the buy side only. Every trade

    // has both a buyer and a seller; adding buy+sell would double-count

    // (broker_daily_agg stores both legs separately). avgPrice is the true

    // floorsheet average contract amount / quantity.

    let skippedIncomplete = 0;

    const stocks = [...stockMap.values()]

      .map((s) => {

        const brokers = brokerBreakdown.get(s.symbol);

        let buyQty = 0, buyAmt = 0, sellQty = 0, sellAmt = 0;

        if (brokers) for (const b of brokers.values()) { buyQty += b.buyQty; buyAmt += b.buyAmt; sellQty += b.sellQty; sellAmt += b.sellAmt; }

        // Verified-only: buy legs must equal sell legs (complete day).

        if (Math.abs(buyQty - sellQty) > 0.01 || Math.abs(buyAmt - sellAmt) > 0.5) { skippedIncomplete++; return null; }

        return {

          symbol: s.symbol,

          name: s.name,

          qty: buyQty,

          amount: buyAmt,

          trades: txMap.get(s.symbol) ?? 0,

          avgPrice: buyQty > 0 ? buyAmt / buyQty : 0,

          brokerCount: brokers ? brokers.size : 0,

        };

      })

      .filter(Boolean)

      .sort((a: any, b: any) => b.amount - a.amount);

    const stockBrokers: Record<string, Array<any>> = {};

    // Full breakdown only for one symbol (see header note): the whole-map

    // response was 1.8 MB and slowed every Flow/Panels load.

    const breakdownSource = symbol ? brokerBreakdown : new Map<string, Map<string, any>>();

    for (const [sym, bm] of breakdownSource) {

      stockBrokers[sym] = [...bm.entries()]

        .map(([id, b]) => ({

          id,

          buyQty: b.buyQty,

          buyAmt: b.buyAmt,

          sellQty: b.sellQty,

          sellAmt: b.sellAmt,

          netQty: b.buyQty - b.sellQty,

          netAmt: b.buyAmt - b.sellAmt,

          avgBuyPrice: b.buyQty > 0 ? b.buyAmt / b.buyQty : 0,

          avgSellPrice: b.sellQty > 0 ? b.sellAmt / b.sellQty : 0,

          action:

            b.buyAmt > 0 && b.sellAmt === 0

              ? "aggressive-buy"

              : b.sellAmt > 0 && b.buyAmt === 0

                ? "aggressive-sell"

                : b.buyAmt > 0 && b.sellAmt > 0

                  ? "hold"

                  : "none",

        }))

        .sort((a, b) => b.netAmt - a.netAmt);

    }

    return {

      date: toDate,

      from: fromDate,

      to: toDate,

      range,

      daysAvailable: rangeDates.length,

      skippedIncomplete,

      storedDatesUsed: rangeDates,

      stocks,

      stockBrokers,

      source: "database:broker_daily_agg",

    };

  }

}
