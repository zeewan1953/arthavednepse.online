import { db } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const symbol = (searchParams.get("symbol") ?? "").trim().toUpperCase();
  const limit = Math.min(Number(searchParams.get("limit") ?? "500"), 2000);
  if (!symbol) return Response.json({ error: "symbol required" }, { status: 400 });
  try {
    const r = await db.execute({
      sql: "SELECT tradeDate, stockSymbol, securityName, buyerMemberId, sellerMemberId, contractQuantity, contractAmount, tradeOrder FROM floorsheet_trades WHERE stockSymbol = ? ORDER BY tradeDate DESC, tradeOrder ASC LIMIT ?",
      args: [symbol, limit],
    });
    const trades = r.rows.map((row: any) => ({
      tradeDate: String(row.tradeDate),
      stockSymbol: String(row.stockSymbol),
      securityName: String(row.securityName),
      buyerMemberId: String(row.buyerMemberId),
      sellerMemberId: String(row.sellerMemberId),
      contractQuantity: Number(row.contractQuantity),
      contractAmount: Number(row.contractAmount),
      tradeOrder: Number(row.tradeOrder),
    }));
    return Response.json({ trades, count: trades.length });
  } catch (e) {
    return Response.json({ error: String(e), trades: [] }, { status: 500 });
  }
}
