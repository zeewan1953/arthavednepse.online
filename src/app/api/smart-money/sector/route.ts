import { queryRows } from "@/lib/charting/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const dRows = (await queryRows(`SELECT MAX(tradeDate) AS d FROM floorsheet_trades`, [])) as any[];
    const latestDate = dRows?.[0]?.d ? String(dRows[0].d) : null;
    if (!latestDate) {
      return Response.json({ s: "unavailable", sectors: [], asOf: null });
    }

    const rows = (await queryRows(
      `SELECT s.sector AS sector,
         SUM(CASE WHEN f.buyerMemberId IS NOT NULL THEN f.contractAmount ELSE 0 END) AS buyV,
         SUM(CASE WHEN f.sellerMemberId IS NOT NULL THEN f.contractAmount ELSE 0 END) AS sellV,
         COUNT(DISTINCT f.stockSymbol) AS stocks,
         COUNT(DISTINCT f.buyerMemberId) AS buyBrokers,
         COUNT(DISTINCT f.sellerMemberId) AS sellBrokers
       FROM floorsheet_trades f LEFT JOIN symbols s ON s.symbol = f.stockSymbol
       WHERE f.tradeDate = ? GROUP BY s.sector`,
      [latestDate],
    )) as any[];

    const sectors = rows.map((r) => {
      const buyV = Number(r.buyV ?? 0);
      const sellV = Number(r.sellV ?? 0);
      return {
        sector: r.sector ? String(r.sector) : "Unknown",
        buyValue: Number(buyV.toFixed(2)),
        sellValue: Number(sellV.toFixed(2)),
        netActivity: Number((buyV - sellV).toFixed(2)),
        turnover: Number(buyV.toFixed(2)),
        stocks: Number(r.stocks ?? 0),
        buyBrokers: Number(r.buyBrokers ?? 0),
        sellBrokers: Number(r.sellBrokers ?? 0),
      };
    }).sort((a, b) => Math.abs(b.netActivity) - Math.abs(a.netActivity));

    return Response.json({ s: "ok", asOf: latestDate, sectors });
  } catch (e) {
    return Response.json({ s: "error", error: (e as Error)?.message ?? "Failed" }, { status: 502 });
  }
}