import { queryRows } from "@/lib/charting/store";
import { db } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    // DB connectivity
    let dbOk = false;
    try {
      await db.execute("SELECT 1");
      dbOk = true;
    } catch {
      dbOk = false;
    }

    // Historical coverage from floorsheet_trades
    const covRows = (await queryRows(
      `SELECT MIN(tradeDate) AS minD, MAX(tradeDate) AS maxD, COUNT(*) AS cnt, COUNT(DISTINCT tradeDate) AS days FROM floorsheet_trades`,
      [],
    )) as any[];
    const cov = covRows?.[0] ?? {};
    const minDate = cov.minD ? String(cov.minD) : null;
    const maxDate = cov.maxD ? String(cov.maxD) : null;
    const totalTrades = Number(cov.cnt ?? 0);
    const distinctDays = Number(cov.days ?? 0);

    // Last received timestamp (max receivedAt if column exists)
    let lastEvent: string | null = null;
    try {
      const r = (await queryRows(
        `SELECT MAX(syncedAt) AS lastR FROM floorsheet_trades`,
        [],
      )) as any[];
      const v = r?.[0]?.lastR;
      lastEvent = v ? new Date(Number(v)).toISOString() : null;
    } catch {
      lastEvent = null;
    }

    // Reconciliation: buyer vs seller value/qty for latest date
    let recon: any = null;
    if (maxDate) {
      const r = (await queryRows(
        `SELECT SUM(contractAmount) AS tv, SUM(contractQuantity) AS tq,
                SUM(CASE WHEN buyerMemberId IS NOT NULL THEN contractAmount ELSE 0 END) AS buyV,
                SUM(CASE WHEN sellerMemberId IS NOT NULL THEN contractAmount ELSE 0 END) AS sellV
         FROM floorsheet_trades WHERE tradeDate = ?`,
        [maxDate],
      )) as any[];
      const row = r?.[0] ?? {};
      const buyV = Number(row.buyV ?? 0);
      const sellV = Number(row.sellV ?? 0);
      const tq = Number(row.tq ?? 0);
      const tv = Number(row.tv ?? 0);
      recon = {
        date: maxDate,
        totalValue: tv,
        totalQty: tq,
        buyerValue: buyV,
        sellerValue: sellV,
        imbalanceValue: buyV - sellV,
        imbalancePct: buyV + sellV > 0 ? ((buyV - sellV) / (buyV + sellV)) * 100 : 0,
      };
    }

    // Distinct symbols covered
    let symbols = 0;
    try {
      const r = (await queryRows(`SELECT COUNT(DISTINCT stockSymbol) AS c FROM floorsheet_trades`, [])) as any[];
      symbols = Number(r?.[0]?.c ?? 0);
    } catch {}

    // Data freshness
    const now = Date.now();
    const lastMs = lastEvent ? Date.parse(lastEvent) : null;
    const ageSec = lastMs ? Math.round((now - lastMs) / 1000) : null;

    const status =
      !dbOk ? "error" :
      totalTrades === 0 ? "unavailable" :
      ageSec != null && ageSec < 300 ? "live" :
      ageSec != null && ageSec < 3600 ? "delayed" : "historical";

    return Response.json({
      s: "ok",
      db: dbOk ? "connected" : "disconnected",
      dataProvider: "Atharv",
      historicalCoverage: {
        minDate,
        maxDate,
        distinctDays,
        totalTrades,
        distinctSymbols: symbols,
      },
      lastLiveEvent: lastEvent,
      dataAgeSeconds: ageSec,
      connectionState: status,
      dailyArchive: {
        latestDate: maxDate,
        status: maxDate ? "archived" : "none",
      },
      completeness: {
        hasTrades: totalTrades > 0,
        hasSymbols: symbols > 0,
      },
      reconciliation: recon,
      asOf: new Date().toISOString(),
    });
  } catch (e) {
    return Response.json({ s: "error", error: (e as Error)?.message ?? "Failed" }, { status: 502 });
  }
}