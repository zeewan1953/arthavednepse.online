import { getLiveSyncStatus } from "@/lib/live-sync";
import { execute } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/system/data-sources
 *
 * Plain report for the user: which source feeds which table, what was kept,
 * what was rejected, and where the two sources disagreed. Reads only the
 * database + the in-memory live-sync status — no upstream fetch, so it is
 * always fast and never slows the app.
 */
async function scalar(sql: string): Promise<string | number | null> {
  try {
    const r = await execute(sql);
    const row = r.rows[0] as Record<string, unknown> | undefined;
    if (!row) return null;
    const v = Object.values(row)[0];
    return v === undefined || v === null ? null : (v as string | number);
  } catch {
    return null;
  }
}

export async function GET() {
  const [
    stockRows, stockDays, latestStockDate,
    indexDays, latestIndexDate,
    todayStocks, todayIndexRows,
    brokerRows, latestBrokerDate,
  ] = await Promise.all([
    scalar("SELECT COUNT(*) FROM stock_daily_ohlcv"),
    scalar("SELECT COUNT(DISTINCT tradeDate) FROM stock_daily_ohlcv"),
    scalar("SELECT MAX(tradeDate) FROM stock_daily_ohlcv"),
    scalar("SELECT COUNT(*) FROM index_daily"),
    scalar("SELECT MAX(tradeDate) FROM index_daily"),
    scalar("SELECT COUNT(*) FROM stock_daily_ohlcv WHERE tradeDate = (SELECT MAX(tradeDate) FROM stock_daily_ohlcv)"),
    scalar("SELECT COUNT(*) FROM index_daily WHERE tradeDate = (SELECT MAX(tradeDate) FROM index_daily)"),
    scalar("SELECT COUNT(*) FROM merolagani_broker_daily"),
    scalar("SELECT MAX(tradeDate) FROM merolagani_broker_daily"),
  ]);

  const s = getLiveSyncStatus();

  return Response.json({
    generatedAt: new Date().toISOString(),
    sources: {
      nepseDirectApi: {
        usedFor: ["NEPSE index + sub-indices (index_daily)", "live board check (close agreement)"],
        note: "Empty live board after close is normal and is treated as no data, never as zeros.",
      },
      sharehubPublicApi: {
        usedFor: ["today's close/volume check per symbol (page 1)", "full price history in data/historical_market.db via scripts/collect-sharehub-history2.mjs", "dividend records in the history DB"],
        note: "Broker detail/history endpoints return 401 (paid licence). Not bypassed, not faked. Broker buy/sell comes from the NEPSE floorsheet instead.",
      },
      merolaganiLiveBoard: {
        usedFor: ["30-second live prices, turnover OHLC, broker daily summary"],
      },
    },
    database: {
      stockDailyRows: stockRows,
      stockDays,
      latestStockDate,
      stocksOnLatestDay: todayStocks,
      indexRows: indexDays,
      latestIndexDate,
      indexRowsOnLatestDay: todayIndexRows,
      brokerRows,
      latestBrokerDate,
      liveSync: {
        lastStatus: s.lastStatus,
        lastSuccessAt: s.lastSuccessAt ? new Date(s.lastSuccessAt).toISOString() : null,
        lastStocks: s.lastStocks,
        lastBrokers: s.lastBrokers,
        indexRowsLastTick: s.indexRows,
      },
    },
    accuracy: {
      rule: "A bar is kept only after hard OHLCV checks pass. Source disagreements keep the live value and are reported below.",
      sharehubChecked: s.verifyShareHubChecked,
      sharehubMatchedClose: s.verifyMatchedClose,
      sharehubMatchedQty: s.verifyMatchedQty,
      nepseLiveSymbols: s.verifyNepseLiveSymbols,
      nepseMatchedClose: s.verifyNepseMatchedClose,
      rejectedCount: s.rejectedCount,
      rejectedSample: s.rejectedSample,
      disagreementCount: s.disagreementCount,
      disagreementSample: s.disagreementSample,
      lastVerifyAt: s.lastVerifyAt ? new Date(s.lastVerifyAt).toISOString() : null,
    },
  });
}
