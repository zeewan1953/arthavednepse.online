import { favoriteBrokerTopStocks, favoriteStockBrokers } from "@/lib/broker-favorite-data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const range = url.searchParams.get("range") || "1D";
  const symbol = url.searchParams.get("symbol");
  try {
    if (symbol) {
      const data = await favoriteStockBrokers(symbol.toUpperCase(), range);
      return Response.json({ success: true, ...data });
    }
    const data = await favoriteBrokerTopStocks(range);
    return Response.json({ success: true, ...data });
  } catch (e) {
    return Response.json({ success: false, error: (e as Error)?.message ?? "Failed" }, { status: 502 });
  }
}
