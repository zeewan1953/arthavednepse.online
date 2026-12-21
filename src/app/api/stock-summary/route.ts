import "server-only";

import { db } from "@/lib/db";

import { TRADING_DAYS } from "@/lib/trading-periods";

import { cached } from "@/lib/nepse";

export const runtime = "nodejs";

export const dynamic = "force-dynamic";

const CACHE_HEADERS = { "Cache-Control": "private, max-age=60, stale-while-revalidate=120" };

function cmf(rows: Array<{ close: number; high: number; low: number; volume: number }>, period = 7): number | null {

  if (rows.length < period) return null;

  const slice = rows.slice(-period);

  let sum = 0;

  for (const r of slice) {

    const h = r.high || 0;

    const l = r.low || 0;

    const c = r.close || 0;

    const range = h - l || 1;

    const mfm = ((c - l) - (h - c)) / range;

    sum += mfm * (r.volume || 0);

  }

  const vol = slice.reduce((s, r) => s + (r.volume || 0), 0) || 1;

  return sum / vol;

}

function mfi(rows: Array<{ close: number; high: number; low: number; volume: number }>, period = 5): number | null {

  if (rows.length < period + 1) return null;

  let pos = 0;

  let neg = 0;

  const slice = rows.slice(-period - 1);

  for (let i = 1; i < slice.length; i++) {

    const prev = slice[i - 1].close;

    const curr = slice[i].close;

    const flow = curr > prev ? slice[i].volume : curr < prev ? -slice[i].volume : 0;

    if (flow > 0) pos += flow;

    else neg += Math.abs(flow);

  }

  if (neg === 0) return pos > 0 ? 100 : 50;

  const fr = pos / neg;

  return 100 - 100 / (1 + fr);

}

function volZ(rows: Array<{ volume: number }>, period = 20): number | null {

  if (rows.length < period) return null;

  const slice = rows.slice(-period).map((r) => r.volume || 0);

  const mean = slice.reduce((a, b) => a + b, 0) / slice.length;

  const std = Math.sqrt(slice.reduce((a, b) => a + (b - mean) ** 2, 0) / slice.length) || 1;

  const last = slice[slice.length - 1];

  return (last - mean) / std;

}

/**

 * Stock-wise broker summary over a range, DB-only.

 *

 * Range = last N *stored* trading days in broker_daily_agg (1D/3D/1W/1M/3M).

 * Broker buy/sell amounts and quantities are summed over exactly those days.

 * LTP / change / quantity / turnover come from the live `stocks` table and

 * are labelled as the latest snapshot (source: "stocks-snapshot") — they are

 * NOT range totals, and the response says so via `priceSnapshotNote`.

 * CMF/MFI/VolZ are computed from stock_daily_ohlcv as before (technical

 * indicators, not broker flow).

 */

export async function GET(req: Request) {

  try {

    const url = new URL(req.url);

    const range = url.searchParams.get("range") || "1D";

    const sort = url.searchParams.get("sort") || "turnover";

    const nDays = TRADING_DAYS[range];

    if (!nDays) {

      return Response.json({ error: `Invalid range: ${range}` }, { status: 400 });

    }

    // Historical range data changes at most once a day (15:10 sync): serve

    // repeat requests from the SWR cache (5 min) keyed by range/sort.

    const payload = await cached(

      `stock-summary:${range}:${sort}`,

      300_000,

      () => loadStockSummary({ range, nDays, sort }),

    );

    return Response.json(payload, { headers: CACHE_HEADERS });

  } catch (e) {

    return Response.json({ error: (e as Error)?.message ?? "Query failed" }, { status: 502 });

  }

}

async function loadStockSummary({

  range,

  nDays,

  sort,

}: {

  range: string;

  nDays: number;

  sort: string;

}): Promise<any> {

  {

    // Stored trading days, newest first — the only date authority.

    const dateRows = await db.execute(

      "SELECT DISTINCT tradeDate FROM broker_daily_agg ORDER BY tradeDate DESC",

    );

    const storedDates = dateRows.rows.map((r: any) => String(r.tradeDate));

    const rangeDates = storedDates.slice(0, Math.min(nDays, storedDates.length));

    if (!rangeDates.length) {

      return {

        date: null,

        range,

        count: 0,

        stocks: [],

        source: "database",

        available: false,

        message:

          "No floorsheet data stored yet. It is saved daily at 3:10 PM NPT (or use Sync Now on the Broker Analysis page).",

      };

    }

    const placeholders = rangeDates.map(() => "?").join(",");

    // Broker totals per stock over the range date set.

    const aggRows = await db.execute({

      sql: `SELECT stockSymbol, SUM(buyAmt) as brokerBuy, SUM(sellAmt) as brokerSell,

                   SUM(netAmt) as brokerNet, SUM(buyQty) as brokerBuyQty, SUM(sellQty) as brokerSellQty

            FROM broker_daily_agg

            WHERE tradeDate IN (${placeholders})

            GROUP BY stockSymbol`,

      args: rangeDates,

    });

    const brokerMap = new Map<string, { brokerBuy: number; brokerSell: number; brokerNet: number; brokerBuyQty: number; brokerSellQty: number }>();

    for (const r of aggRows.rows as any[]) {

      brokerMap.set(String(r.stockSymbol), {

        brokerBuy: Number(r.brokerBuy) || 0,

        brokerSell: Number(r.brokerSell) || 0,

        brokerNet: Number(r.brokerNet) || 0,

        brokerBuyQty: Number(r.brokerBuyQty) || 0,

        brokerSellQty: Number(r.brokerSellQty) || 0,

      });

    }

    // Live stocks table (latest snapshot for LTP/change/qty labels).

    const stockRows = await db.execute({

      sql: "SELECT symbol, lastTradedPrice, percentageChange, totalTradeQuantity FROM stocks ORDER BY totalTradeQuantity DESC",

    });

    // Recent OHLCV for technical indicators: only the last 25 bars per

    // symbol (all that CMF/MFI/VolZ use), never the full history.

    const symbols = [...brokerMap.keys()];

    const ohlcvBySymbol = new Map<string, Array<{ tradeDate: string; open: number; high: number; low: number; close: number; volume: number }>>();

    if (symbols.length) {

      const symPlaceholders = symbols.map(() => "?").join(",");

      const ohlcvRows = await db.execute({

        sql: `SELECT symbol, tradeDate, open, high, low, close, volume FROM (

                SELECT symbol, tradeDate, open, high, low, close, volume,

                       ROW_NUMBER() OVER (PARTITION BY symbol ORDER BY tradeDate DESC) AS rn

                FROM stock_daily_ohlcv WHERE symbol IN (${symPlaceholders})

              ) WHERE rn <= 25 ORDER BY symbol, tradeDate ASC`,

        args: symbols,

      });

      for (const r of ohlcvRows.rows as any[]) {

        const sym = String(r.symbol);

        if (!ohlcvBySymbol.has(sym)) ohlcvBySymbol.set(sym, []);

        ohlcvBySymbol.get(sym)!.push({

          tradeDate: String(r.tradeDate),

          open: Number(r.open) || 0,

          high: Number(r.high) || 0,

          low: Number(r.low) || 0,

          close: Number(r.close) || 0,

          volume: Number(r.volume) || 0,

        });

      }

    }

    // Floorsheet range totals per stock (same date set as the broker columns).

    // quantity/turnover here must match the broker_buy_qty sum for the stock:

    // every trade has exactly one buyer leg, so buy qty = total traded qty.

    const fsRows = await db.execute({

      sql: `SELECT stockSymbol, SUM(contractQuantity) AS qty, SUM(contractAmount) AS amt, COUNT(*) AS trades

            FROM floorsheet_trades WHERE tradeDate IN (${placeholders}) GROUP BY stockSymbol`,

      args: rangeDates,

    });

    const fsMap = new Map<string, { qty: number; amt: number; trades: number }>();

    for (const r of fsRows.rows as any[]) {

      fsMap.set(String(r.stockSymbol), { qty: Number(r.qty) || 0, amt: Number(r.amt) || 0, trades: Number(r.trades) || 0 });

    }

    const out: any[] = [];

    let skippedIncomplete = 0;

    for (const s of stockRows.rows as any[]) {

      const sym = String(s.symbol);

      const b = brokerMap.get(sym);

      if (!b) continue;

      // Verified-only: a complete day has buy legs == sell legs per stock.

      if (Math.abs(b.brokerBuyQty - b.brokerSellQty) > 0.01 || Math.abs(b.brokerBuy - b.brokerSell) > 0.5) { skippedIncomplete++; continue; }

      const fs = fsMap.get(sym);

      if (!fs) { skippedIncomplete++; continue; } // never mix snapshot price into a range total

      const ltp = Number(s.lastTradedPrice) || 0;

      const qty = fs.qty;

      const change = Number(s.percentageChange) || 0;

      const turnover = fs.amt;

      const trades = fs.trades;

      const ohlcv = ohlcvBySymbol.get(sym) || [];

      const avgPrice = qty > 0 && turnover > 0 ? turnover / qty : null;

      const cmfVal = cmf(ohlcv);

      const mfiVal = mfi(ohlcv);

      const volZVal = volZ(ohlcv);

      let turnoverLabel = "";

      if (turnover >= 1e7) {

        turnoverLabel = `${(turnover / 1e7).toFixed(2)} Cr`;

      } else if (turnover >= 1e5) {

        turnoverLabel = `${(turnover / 1e5).toFixed(2)} L`;

      } else if (turnover >= 1000) {

        turnoverLabel = `${(turnover / 1000).toFixed(2)} K`;

      } else {

        turnoverLabel = turnover.toFixed(0);

      }

      out.push({

        symbol: sym,

        ltp,

        changePct: change,

        quantity: qty,

        turnoverLabel,

        turnover,

        avgPrice,

        trades,

        brokerBuy: b.brokerBuy,

        brokerSell: b.brokerSell,

        brokerNet: b.brokerNet,

        brokerBuyQty: b.brokerBuyQty,

        brokerSellQty: b.brokerSellQty,

        cmf: cmfVal,

        mfi: mfiVal,

        volZ: volZVal,

      });

    }

    // Sort

    if (sort === "net") {

      out.sort((a, b) => (b.brokerNet || 0) - (a.brokerNet || 0));

    } else if (sort === "buy") {

      out.sort((a, b) => (b.brokerBuy || 0) - (a.brokerBuy || 0));

    } else if (sort === "sell") {

      out.sort((a, b) => (a.brokerSell || 0) - (b.brokerSell || 0));

    } else if (sort === "cmf") {

      out.sort((a, b) => (b.cmf || 0) - (a.cmf || 0));

    } else if (sort === "mfi") {

      out.sort((a, b) => (b.mfi || 0) - (a.mfi || 0));

    } else {

      out.sort((a, b) => b.turnover - a.turnover);

    }

    return {

      date: rangeDates[0],

      from: rangeDates[rangeDates.length - 1],

      to: rangeDates[0],

      range,

      daysAvailable: rangeDates.length,

      storedDatesTotal: storedDates.length,

      skippedIncomplete,

      count: out.length,

      stocks: out,

      source: "database:broker_daily_agg",

      priceSnapshotNote: "LTP, Change% and Quantity are the latest stocks snapshot; broker buy/sell columns are range totals.",

    };

  }

}
