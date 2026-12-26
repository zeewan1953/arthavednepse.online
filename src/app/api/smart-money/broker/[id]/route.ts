import { queryRows } from "@/lib/charting/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const brokerId = id;
  try {
    const dRows = (await queryRows(`SELECT MAX(tradeDate) AS d FROM floorsheet_trades`, [])) as any[];
    const latestDate = dRows?.[0]?.d ? String(dRows[0].d) : null;
    if (!latestDate) return Response.json({ s: "unavailable", broker: brokerId });

    // Stock-wise buy/sell for this broker
    const stockRows = (await queryRows(
      `SELECT stockSymbol,
         SUM(CASE WHEN buyerMemberId = ? THEN contractAmount ELSE 0 END) AS buyV,
         SUM(CASE WHEN sellerMemberId = ? THEN contractAmount ELSE 0 END) AS sellV,
         SUM(CASE WHEN buyerMemberId = ? THEN contractQuantity ELSE 0 END) AS buyQ,
         SUM(CASE WHEN sellerMemberId = ? THEN contractQuantity ELSE 0 END) AS sellQ
       FROM floorsheet_trades WHERE tradeDate = ? AND (buyerMemberId = ? OR sellerMemberId = ?)
       GROUP BY stockSymbol`,
      [brokerId, brokerId, brokerId, brokerId, latestDate, brokerId, brokerId],
    )) as any[];

    const stocks = stockRows.map((r) => {
      const buyV = Number(r.buyV ?? 0);
      const sellV = Number(r.sellV ?? 0);
      return {
        symbol: String(r.stockSymbol),
        buyValue: Number(buyV.toFixed(2)),
        sellValue: Number(sellV.toFixed(2)),
        netValue: Number((buyV - sellV).toFixed(2)),
        buyQty: Number(r.buyQ ?? 0),
        sellQty: Number(r.sellQ ?? 0),
      };
    }).sort((a, b) => Math.abs(b.netValue) - Math.abs(a.netValue));

    const totalBuy = stocks.reduce((s, r) => s + r.buyValue, 0);
    const totalSell = stocks.reduce((s, r) => s + r.sellValue, 0);

    // Historical daily totals for this broker (last 10 dates)
    const histRows = (await queryRows(
      `SELECT tradeDate,
         SUM(CASE WHEN buyerMemberId = ? THEN contractAmount ELSE 0 END) AS buyV,
         SUM(CASE WHEN sellerMemberId = ? THEN contractAmount ELSE 0 END) AS sellV
       FROM floorsheet_trades WHERE (buyerMemberId = ? OR sellerMemberId = ?)
       GROUP BY tradeDate ORDER BY tradeDate DESC LIMIT 10`,
      [brokerId, brokerId, brokerId, brokerId],
    )) as any[];
    const history = histRows.map((r) => {
      const b = Number(r.buyV ?? 0); const s = Number(r.sellV ?? 0);
      return { date: String(r.tradeDate), buyValue: Number(b.toFixed(2)), sellValue: Number(s.toFixed(2)), netValue: Number((b - s).toFixed(2)) };
    });

    return Response.json({
      s: "ok",
      broker: brokerId,
      asOf: latestDate,
      totalBuyValue: Number(totalBuy.toFixed(2)),
      totalSellValue: Number(totalSell.toFixed(2)),
      netValue: Number((totalBuy - totalSell).toFixed(2)),
      stocks,
      history,
    });
  } catch (e) {
    return Response.json({ s: "error", error: (e as Error)?.message ?? "Failed" }, { status: 502 });
  }
}