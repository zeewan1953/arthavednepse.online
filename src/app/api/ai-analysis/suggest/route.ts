import { searchChartSymbols, findSymbol } from "@/lib/charting/store";
import { searchStocks, getAllStocks } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/ai-analysis/suggest?q=NAB
 * Real-symbol suggestions for the AI Stock Analysis page.
 * Sources (real data only): chart symbol store (symbol, name, sector, kind)
 * first; the stocks DB (symbol, name, price, change, traded qty) second.
 * Symbol matches rank before name matches; indices are dropped here because
 * a trade plan only runs on stocks.
 */
export async function GET(req: Request) {
  const q = (new URL(req.url).searchParams.get("q") ?? "").trim().toUpperCase();
  if (!q) return Response.json({ data: [], exact: null });

  const found = new Map<string, { symbol: string; name: string; sector: string | null; price: number | null; changePct: number | null; tradedQty: number | null; symbolMatch: boolean }>();

  // 1) Chart symbol store — has sector; stocks only.
  try {
    const rows = await searchChartSymbols(q, 30);
    for (const r of rows) {
      if (r.kind !== "stock") continue;
      found.set(r.symbol, {
        symbol: r.symbol,
        name: r.name || r.symbol,
        sector: r.sector,
        price: null,
        changePct: null,
        tradedQty: null,
        symbolMatch: r.symbol.toUpperCase().startsWith(q),
      });
    }
  } catch {}

  // 2) Stocks DB — adds real price/change/quantity; fills gaps.
  try {
    const rows = await searchStocks(q);
    for (const r of rows) {
      const cur = found.get(r.symbol);
      if (cur) {
        cur.price = r.lastTradedPrice || null;
        cur.changePct = r.percentageChange ?? null;
        cur.tradedQty = r.totalTradeQuantity || null;
        if (!cur.name || cur.name === r.symbol) cur.name = r.name;
      } else {
        found.set(r.symbol, {
          symbol: r.symbol,
          name: r.name || r.symbol,
          sector: null,
          price: r.lastTradedPrice || null,
          changePct: r.percentageChange ?? null,
          tradedQty: r.totalTradeQuantity || null,
          symbolMatch: r.symbol.toUpperCase().startsWith(q),
        });
      }
    }
  } catch {}

  const data = [...found.values()]
    .sort((a, b) => Number(b.symbolMatch) - Number(a.symbolMatch) || a.symbol.localeCompare(b.symbol))
    .slice(0, 12);

  // Exact symbol hit (typed symbol exists in the real list) → Enter can run it.
  let exact: string | null = null;
  if (data.some((d) => d.symbol.toUpperCase() === q)) exact = q;
  else {
    try {
      const f = await findSymbol(q);
      if (f && f.kind === "stock") exact = f.symbol;
    } catch {}
  }

  return Response.json({ data, exact });
}

/** Top-traded real symbols for the empty-input state. */
export async function POST() {
  try {
    const rows = await getAllStocks();
    const top = [...rows]
      .filter((r) => r.totalTradeQuantity > 0)
      .sort((a, b) => b.totalTradeQuantity - a.totalTradeQuantity)
      .slice(0, 8)
      .map((r) => ({ symbol: r.symbol, name: r.name, price: r.lastTradedPrice || null, changePct: r.percentageChange ?? null, tradedQty: r.totalTradeQuantity }));
    return Response.json({ data: top });
  } catch {
    return Response.json({ data: [] });
  }
}
