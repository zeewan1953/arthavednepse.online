import { searchChartSymbols } from "@/lib/charting/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/level-trading/search?q=NAB
 * Typed suggestions only. An empty query returns nothing: the search bar never
 * shows a preloaded or popular list.
 */
export async function GET(req: Request) {
  const q = (new URL(req.url).searchParams.get("q") ?? "").trim();
  if (!q) return Response.json({ data: [] });
  try {
    const rows = await searchChartSymbols(q, 12);
    const stocks = rows.filter((r) => r.kind === "stock").slice(0, 8);
    return Response.json({
      data: stocks.map((s) => ({ symbol: s.symbol, name: s.name, sector: s.sector })),
    });
  } catch {
    return Response.json({ data: [] });
  }
}
