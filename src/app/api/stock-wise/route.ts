import "server-only";

import { execute } from "@/lib/db";

import { TRADING_DAYS } from "@/lib/trading-periods";

import { computeCMF, computeMFI, computeVolumeZScore } from "@/lib/broker_flow_analytics";

import { cached } from "@/lib/nepse";

import type { NextRequest } from "next/server";

export const runtime = "nodejs";

export const dynamic = "force-dynamic";

const CACHE_HEADERS = { "Cache-Control": "private, max-age=60, stale-while-revalidate=120" };

/**

 * Stock-wise broker activity over a range — DB-only, range-aware.

 *

 * Date authority: the last N *stored* trading days in broker_daily_agg

 * (1D=1, 3D=3, 1W=5, 1M=22, 3M=66). Amount/quantity for every column come

 * from that same date set — no mixing of different days.

 *

 * Buy/sell columns are REAL broker legs from broker_daily_agg

 * (sum of buyQty/sellQty over all brokers for the stock). For any single

 * stock the buy-side totals equal the sell-side totals because every trade

 * has exactly one buyer leg and one seller leg (buyQty sum == sellQty sum);

 * the useful signal is per-broker (see Flow / Broker Wise tabs), not the

 * stock-level net, which is therefore NOT shown as a fake "estimated" number.

 *

 * LTP / change% come from the latest `stocks` snapshot (labelled in the

 * response). CMF/MFI/VolZ come from stock_daily_ohlcv and stay null ("—"

 * in the UI) when there are not enough bars — never faked.

 * Query params: range (1D|3D|1W|1M|3M), date (single stored day),

 * sort (symbol|ltp|change|volume|turnover|buy|sell|net|cmf|mfi|volz|avg).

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

    const sort = sp.get("sort") || "turnover";

    // Optional server-side pagination: ?page=0&limit=50 (limit >= 1).

    // Omitting both keeps the previous full-list response (backward compatible).

    const pageParam = sp.get("page");

    const limitParam = sp.get("limit");

    const page = pageParam != null ? Math.max(0, Math.floor(Number(pageParam)) || 0) : null;

    const limit = limitParam != null ? Math.min(500, Math.max(1, Math.floor(Number(limitParam)) || 50)) : null;

    // Historical ranges change at most once a day (15:10 sync): cache the

    // computed payload per (range, date, sort) for 5 min with SWR.

    const payload = await cached(

      `stock-wise:${range}:${dateParam ?? ""}:${sort}`,

      300_000,

      () => loadStockWise({ range, nDays, dateParam, sort }),

    );

    const out: any = { ...payload };

    if (page != null || limit != null) {

      const all: any[] = payload.stocks ?? [];

      const lim = limit ?? 50;

      const pg = page ?? 0;

      const total = all.length;

      out.stocks = all.slice(pg * lim, (pg + 1) * lim);

      out.total = total;

      out.page = pg;

      out.limit = lim;

      out.hasMore = (pg + 1) * lim < total;

    }

    return Response.json(out, { headers: CACHE_HEADERS });

  } catch (e) {

    return Response.json({ error: (e as Error)?.message ?? "Failed" }, { status: 502 });

  }

}

async function loadStockWise({

  range,

  nDays,

  dateParam,

  sort,

}: {

  range: string;

  nDays: number;

  dateParam?: string;

  sort: string;

}): Promise<any> {

  {

    // Stored trading days, newest first — the only date authority.

    const dateRows = await execute(

      "SELECT DISTINCT tradeDate FROM broker_daily_agg ORDER BY tradeDate DESC",

    );

    const storedDates = dateRows.rows.map((r: any) => String(r.tradeDate));

    if (!storedDates.length) {

      return {

        date: null,

        range,

        stocks: [],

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

    if (!rangeDates.length) {

      return {

        date: null,

        from: null,

        to: null,

        range,

        stocks: [],

        source: "database",

        available: false,

        storedDates: storedDates.slice(0, 10),

        message: `No stored floorsheet data for ${dateParam}.`,

      };

    }

    const placeholders = rangeDates.map(() => "?").join(",");

    // Real broker legs per stock over the range date set.

    const aggRows = await execute(

      `SELECT stockSymbol,

              SUM(buyQty) AS buyQty, SUM(buyAmt) AS buyAmt,

              SUM(sellQty) AS sellQty, SUM(sellAmt) AS sellAmt,

              COUNT(DISTINCT brokerId) AS brokerCount

       FROM broker_daily_agg

       WHERE tradeDate IN (${placeholders})

       GROUP BY stockSymbol`,

      rangeDates as any,

    );

    // Total traded qty/amount per stock from the floorsheet over the SAME

    // dates (avgPrice = amount / qty). Buy-side agg totals must equal these.

    const fsRows = await execute(

      `SELECT stockSymbol, SUM(contractQuantity) AS qty,

              SUM(contractAmount) AS amt, COUNT(*) AS trades,

              MIN(securityName) AS name

       FROM floorsheet_trades

       WHERE tradeDate IN (${placeholders})

       GROUP BY stockSymbol`,

      rangeDates as any,

    );

    const fsMap = new Map<string, { qty: number; amt: number; trades: number; name: string }>();

    for (const r of fsRows.rows as any[]) {

      fsMap.set(String(r.stockSymbol), {

        qty: Number(r.qty) || 0,

        amt: Number(r.amt) || 0,

        trades: Number(r.trades) || 0,

        name: String(r.name || r.stockSymbol),

      });

    }

    // Latest stocks snapshot for LTP / change% (labelled, not range totals).

    // Only symbols that traded in the range (all symbols otherwise).

    const rangeSymbols = [...new Set([...fsMap.keys(), ...aggRows.rows.map((r: any) => String(r.stockSymbol))])];

    let snapRows: { rows: any[] } = { rows: [] };

    if (rangeSymbols.length) {

      const snapPh = rangeSymbols.map(() => "?").join(",");

      snapRows = await execute(

        `SELECT symbol, lastTradedPrice, percentageChange FROM stocks WHERE symbol IN (${snapPh})`,

        rangeSymbols as any,

      );

    }

    const snapMap = new Map<string, { ltp: number | null; changePercent: number | null }>();

    for (const r of snapRows.rows as any[]) {

      snapMap.set(String(r.symbol), {

        ltp: r.lastTradedPrice != null ? Number(r.lastTradedPrice) : null,

        changePercent: r.percentageChange != null ? Number(r.percentageChange) : null,

      });

    }

    // OHLCV bars for CMF/MFI/VolZ (null in UI when too few bars).

    // Only the last 25 bars per symbol are needed: pulling every bar of

    // every symbol over the network was the slow path. Window query.

    const symbols = rangeSymbols;

    const ohlcvMap = new Map<string, Array<{ date: string; open: number; high: number; low: number; close: number; volume: number }>>();

    if (symbols.length) {

      const symPlaceholders = symbols.map(() => "?").join(",");

      const ohlcvRows = await execute(

        `SELECT symbol, tradeDate, open, high, low, close, volume FROM (

           SELECT symbol, tradeDate, open, high, low, close, volume,

                  ROW_NUMBER() OVER (PARTITION BY symbol ORDER BY tradeDate DESC) AS rn

           FROM stock_daily_ohlcv WHERE symbol IN (${symPlaceholders})

         ) WHERE rn <= 25 ORDER BY symbol, tradeDate ASC`,

        symbols as any,

      );

      for (const r of ohlcvRows.rows as any[]) {

        const sym = String(r.symbol);

        if (!ohlcvMap.has(sym)) ohlcvMap.set(sym, []);

        ohlcvMap.get(sym)!.push({

          date: String(r.tradeDate),

          open: Number(r.open) || 0,

          high: Number(r.high) || 0,

          low: Number(r.low) || 0,

          close: Number(r.close) || 0,

          volume: Number(r.volume) || 0,

        });

      }

    }

    const stocks: Array<any> = [];

    let skippedIncomplete = 0;

    for (const r of aggRows.rows as any[]) {

      const symbol = String(r.stockSymbol);

      // Verified-only: a complete day has buy legs == sell legs per stock.

      // A mismatch means a partial/corrupt day — skip the symbol instead

      // of showing wrong numbers.

      const bq = Number(r.buyQty) || 0;

      const sq = Number(r.sellQty) || 0;

      const ba = Number(r.buyAmt) || 0;

      const sa = Number(r.sellAmt) || 0;

      if (Math.abs(bq - sq) > 0.01 || Math.abs(ba - sa) > 0.5) { skippedIncomplete++; continue; }

      const fs = fsMap.get(symbol);

      const totalVolume = fs ? fs.qty : bq;

      const totalTurnover = fs ? fs.amt : ba;

      const avgPrice = totalVolume > 0 ? totalTurnover / totalVolume : null;

      const snap = snapMap.get(symbol);

      const bars = ohlcvMap.get(symbol) || [];

      const cmfVal = computeCMF(bars, 7);

      const mfiVal = computeMFI(bars, 5);

      const volZVal = computeVolumeZScore(bars, 7);

      stocks.push({

        symbol,

        name: fs?.name ?? symbol,

        ltp: snap?.ltp ?? null,

        changePercent: snap?.changePercent != null ? Math.round(snap.changePercent * 100) / 100 : null,

        totalVolume,

        totalTurnover,

        tradeCount: fs?.trades ?? 0,

        avgPrice,

        brokerBuyQty: Number(r.buyQty) || 0,

        brokerSellQty: Number(r.sellQty) || 0,

        brokerBuyAmt: Number(r.buyAmt) || 0,

        brokerSellAmt: Number(r.sellAmt) || 0,

        brokerNetQty: (Number(r.buyQty) || 0) - (Number(r.sellQty) || 0),

        brokerNetAmt: (Number(r.buyAmt) || 0) - (Number(r.sellAmt) || 0),

        brokerCount: Number(r.brokerCount) || 0,

        cmf: cmfVal,

        mfi: mfiVal,

        volumeZScore: volZVal?.zScore ?? null,

      });

    }

    const desc = (a: any, b: any) => (b ?? -Infinity) - (a ?? -Infinity);

    switch (sort) {

      case "symbol": stocks.sort((a, b) => a.symbol.localeCompare(b.symbol)); break;

      case "ltp": stocks.sort((a, b) => desc(a.ltp, b.ltp)); break;

      case "change": stocks.sort((a, b) => desc(a.changePercent, b.changePercent)); break;

      case "volume": stocks.sort((a, b) => desc(a.totalVolume, b.totalVolume)); break;

      case "buy": stocks.sort((a, b) => desc(a.brokerBuyQty, b.brokerBuyQty)); break;

      case "sell": stocks.sort((a, b) => desc(a.brokerSellQty, b.brokerSellQty)); break;

      case "net": stocks.sort((a, b) => desc(a.brokerNetQty, b.brokerNetQty)); break;

      case "cmf": stocks.sort((a, b) => desc(a.cmf, b.cmf)); break;

      case "mfi": stocks.sort((a, b) => desc(a.mfi, b.mfi)); break;

      case "volz": stocks.sort((a, b) => desc(a.volumeZScore, b.volumeZScore)); break;

      case "avg": stocks.sort((a, b) => desc(a.avgPrice, b.avgPrice)); break;

      default: stocks.sort((a, b) => desc(a.totalTurnover, b.totalTurnover));

    }

    return {

      date: rangeDates[0],

      from: rangeDates[rangeDates.length - 1],

      to: rangeDates[0],

      range,

      daysAvailable: rangeDates.length,

      storedDatesTotal: storedDates.length,

      skippedIncomplete,

      stocks,

      source: "database:broker_daily_agg",

      priceSnapshotNote: "LTP and Change% are the latest price snapshot; volume, turnover and broker columns are range totals from the stored floorsheet.",

    };

  }

}
