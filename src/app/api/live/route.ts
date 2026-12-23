import { getNepse, cached, getDailyTradeStats, safeNepseCall } from "@/lib/nepse";
import { saveLiveSnapshot, getOhlcMap, getAllStocks, syncMeroOhlcv, saveStocks } from "@/lib/db";
import { fetchMeroLaganiSummary, calcMeroPercent } from "@/lib/merolagani";
import { syncLiveOnce } from "@/lib/live-sync";
import type { LiveMarketData, Security } from "@rumess/nepse-api";
import { jsonCompressed } from "@/lib/http/json";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

declare global {
  // eslint-disable-next-line no-var
  var __lastLive: LiveMarketData[] | undefined;
}

type Ohlc = { openPrice: number; highPrice: number; lowPrice: number; averageTradedPrice: number };

/**
 * Live market data for the browser.
 *
 * Fast path (normal case): read the D: database only. The 30-second background
 * sync (src/lib/live-sync.ts, started in instrumentation.ts) is the only thing
 * that fetches MeroLagani and writes — browser requests never do that work, so
 * any number of open tabs costs the source nothing and the page never waits on
 * an upstream fetch.
 *
 * Slow path (DB cold/empty, e.g. right after server start): run one sync tick
 * inline, then serve from the DB. If even that fails, fall back to the direct
 * NEPSE feeds and finally to the in-memory snapshot.
 */

// Fetch from MeroLagani as PRIMARY source (real NEPSE data)
async function fetchFromMeroLagani(): Promise<{ rows: LiveMarketData[]; source: string; raw: import("@/lib/merolagani").MeroMarketSummary | null } | null> {
  const mero = await fetchMeroLaganiSummary();
  if (!mero?.stock?.detail?.length) return null;

  // Use turnover detail as primary source (has OHLC + LTP + volume)
  const turnoverMap = new Map<string, typeof mero.turnover.detail[0]>();
  if (mero.turnover?.detail) {
    for (const t of mero.turnover.detail) {
      turnoverMap.set(t.s, t);
    }
  }

  const rows: LiveMarketData[] = mero.stock.detail.map((s) => {
    const pc = calcMeroPercent(s);
    const prevClose = s.lp - s.c;
    const t = turnoverMap.get(s.s);
    return {
      securityId: 0,
      securityName: s.s,
      symbol: s.s,
      indexId: 0,
      openPrice: t?.op ?? 0,
      highPrice: t?.h ?? 0,
      lowPrice: t?.l ?? 0,
      totalTradeQuantity: s.q,
      // Real traded value when the turnover block has it, else price x quantity.
      totalTradeValue: t?.t ?? s.lp * s.q,
      lastTradedPrice: s.lp,
      percentageChange: pc,
      lastUpdatedDateTime: mero.overall?.d ?? "",
      lastTradedVolume: s.q,
      previousClose: prevClose,
      averageTradedPrice: t?.lp ?? 0,
    };
  });

  if (rows.length > 50) {
    return { rows, source: "live", raw: mero };
  }
  return null;
}

// Read the whole live board from the database (stocks + live_ohlc joined in
// memory). Returns [] when the DB has no usable rows yet.
async function rowsFromDb(): Promise<LiveMarketData[]> {
  try {
    const [dbStocks, dbOhlc] = await Promise.all([getAllStocks(), getOhlcMap()]);
    if (!dbStocks.length) return [];
    return dbStocks.map((s) => {
      const o = dbOhlc.get(s.symbol);
      return {
        securityId: 0,
        securityName: s.name,
        symbol: s.symbol,
        indexId: 0,
        openPrice: o?.openPrice ?? 0,
        highPrice: o?.highPrice ?? 0,
        lowPrice: o?.lowPrice ?? 0,
        totalTradeQuantity: s.totalTradeQuantity,
        totalTradeValue: s.totalTradeQuantity * s.lastTradedPrice,
        lastTradedPrice: s.lastTradedPrice,
        percentageChange: s.percentageChange,
        lastUpdatedDateTime: "",
        lastTradedVolume: s.totalTradeQuantity,
        previousClose: Number.isFinite(s.percentageChange) && s.percentageChange !== -100 && s.lastTradedPrice > 0
          ? s.lastTradedPrice / (1 + s.percentageChange / 100)
          : 0,
        averageTradedPrice: o?.averageTradedPrice ?? 0,
      } satisfies LiveMarketData;
    });
  } catch {
    return [];
  }
}

async function loadAll(): Promise<{ rows: LiveMarketData[]; source: string }> {
  // 0. Database first — the background sync keeps it fresh every 30 seconds
  //    while the market is open. This is the normal path and it is fast:
  //    no upstream fetch, no writes, nothing to slow the page down.
  const fromDb = await rowsFromDb();
  if (fromDb.length > 50) {
    globalThis.__lastLive = fromDb;
    return { rows: fromDb, source: "database" };
  }

  // 0b. DB is cold/empty: kick off a sync in the background (non-blocking)
  //     and fall through to the MeroLagani fetch below. This avoids making the
  //     first request wait on an upstream sync tick.
  void syncLiveOnce("live-route-cold").catch(() => null);

  // 1. Try MeroLagani directly (same source the background sync uses).
  const meroData = await fetchFromMeroLagani();
  if (meroData) {
    globalThis.__lastLive = meroData.rows;
    try { await saveLiveSnapshot(meroData.rows); } catch { /* db optional */ }
    // Sync OHLCV/stocks in the background — never block the live response.
    try {
      if (meroData.raw?.turnover?.detail?.length && meroData.raw.turnover.date) {
        const rawDate = meroData.raw.turnover.date;
        const tradeDate = rawDate.split(" ")[0].replace(/\//g, "-");
        if (/^\d{4}-\d{2}-\d{2}$/.test(tradeDate)) {
          void syncMeroOhlcv(tradeDate, meroData.raw.turnover.detail).catch(() => {});
        }
        void saveStocks(meroData.raw.stock.detail.map((s) => ({
          symbol: s.s, name: s.s,
          lastTradedPrice: s.lp,
          percentageChange: calcMeroPercent(s),
          totalTradeQuantity: s.q,
        }))).catch(() => {});
      }
    } catch { /* optional */ }
    return meroData;
  }

  // 2. Try direct NEPSE
  const nepse = getNepse();
  const live = await safeNepseCall(() => nepse.getLiveMarket(), "Live market data").catch(() => [] as LiveMarketData[]);
  if (Array.isArray(live) && live.length > 50) {
    globalThis.__lastLive = live;
    try { await saveLiveSnapshot(live); } catch { /* db optional */ }
    return { rows: live, source: "live" };
  }

  // 3. Security list + daily stats
  const [securities, stats] = await Promise.all([
    cached("seclist", 3_600_000, () => safeNepseCall(() => nepse.getSecurityList(), "Security list")).catch(() => []),
    getDailyTradeStats().catch(() => []),
  ]);
  const statMap = new Map(stats.map((s) => [s.symbol, s]));
  let ohlc = new Map<string, Ohlc>();
  try { ohlc = await getOhlcMap(); } catch { /* db optional */ }

  const active = (securities ?? []).filter((s: Security) => s.activeStatus === "A");
  if (active.length) {
    const rows = active
      .map((s: Security) => {
        const st = statMap.get(s.symbol);
        const o = ohlc.get(s.symbol);
        const ltp = st?.lastTradedPrice ?? st?.closePrice ?? 0;
        return {
          securityId: s.id,
          securityName: s.securityName ?? s.name,
          symbol: s.symbol,
          indexId: 0,
          openPrice: o?.openPrice ?? 0,
          highPrice: o?.highPrice ?? 0,
          lowPrice: o?.lowPrice ?? 0,
          totalTradeQuantity: st?.totalTradeQuantity ?? 0,
          totalTradeValue: (st?.totalTradeQuantity ?? 0) * (st?.closePrice ?? ltp),
          lastTradedPrice: ltp,
          percentageChange: st?.percentageChange ?? 0,
          lastUpdatedDateTime: "",
          lastTradedVolume: st?.totalTradeQuantity ?? 0,
          previousClose: st?.previousClose ?? 0,
          averageTradedPrice: o?.averageTradedPrice ?? 0,
        };
      })
      .sort((a, b) => b.percentageChange - a.percentageChange) satisfies LiveMarketData[];
    return { rows, source: stats.length ? "list+stats" : "list" };
  }

  // 4. Snapshot / database
  if (globalThis.__lastLive?.length) {
    return { rows: globalThis.__lastLive, source: "snapshot" };
  }

  if (fromDb.length > 0) {
    return { rows: fromDb, source: "database" };
  }

  return { rows: [], source: "empty" };
}

export async function GET(req: Request) {
  try {
    const { rows, source } = await cached("live", 1_000, loadAll);
    // 177 KB uncompressed: gzip cuts it to about a tenth in dev and on hosts
    // that do not compress API routes. Market data is never cached.
    return jsonCompressed(
      { data: rows, count: rows.length, source },
      { acceptEncoding: req.headers.get("accept-encoding"), headers: { "cache-control": "no-store" } },
    );
  } catch (e) {
    return Response.json(
      { error: (e as Error)?.message ?? "Failed to load live market" },
      { status: 502 },
    );
  }
}
