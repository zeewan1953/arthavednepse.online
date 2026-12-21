import { getFloorBrokerData, getMeroBrokerData } from "@/lib/db";

import { getTradingDays, todayStr } from "@/lib/date-utils";

export const runtime = "nodejs";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {

  const { searchParams } = new URL(req.url);

  const brokerCode = searchParams.get("broker_code");

  const fromParam = searchParams.get("from");

  const toParam = searchParams.get("to");

  if (!brokerCode || !fromParam || !toParam) {

    return Response.json({ error: "broker_code, from, to params required" }, { status: 400 });

  }

  try {

    const tradingDays = getTradingDays(fromParam, toParam);

    const results: Array<Record<string, unknown>> = [];

    let liveFetched = false;

    for (const day of tradingDays) {

      const isToday = day === todayStr();

      let row = await getFloorBrokerData(day, brokerCode);

      if (!row) {

        row = await getMeroBrokerData(day, brokerCode);

      }

      // Read-only: an unverified live fetch is NEVER written to the DB

      // from a read path (the old code saved under a client-supplied

      // date with a random sleep). Missing days stay null; the daily

      // sync (15:10 NPT) is the only writer. `liveFetched` kept for

      // shape compat, always false now.

      void isToday; void liveFetched;

      if (row) {

        results.push({

          date: day,

          buy_qty: row.buyQty,

          sell_qty: row.sellQty,

          net_qty: row.netQty,

          buy_amt: row.buyAmt,

          sell_amt: row.sellAmt,

          net_amt: row.netAmt,

          source: row.source,

        });

      } else {

        results.push({

          date: day,

          buy_qty: null,

          sell_qty: null,

          net_qty: null,

          buy_amt: null,

          sell_amt: null,

          net_amt: null,

          source: null,

        });

      }

    }

    return Response.json({

      broker_code: brokerCode,

      from: fromParam,

      to: toParam,

      trading_days: tradingDays.length,

      results,

    });

  } catch (e) {

    return Response.json({ error: (e as Error)?.message ?? "Query failed" }, { status: 502 });

  }

}
