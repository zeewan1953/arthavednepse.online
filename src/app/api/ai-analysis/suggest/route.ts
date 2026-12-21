import { searchChartSymbols, findSymbol, listStockSymbols } from "@/lib/charting/store";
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
  const url = new URL(req.url);
  const q = (url.searchParams.get("q") ?? "").trim().toUpperCase();
  // Full A-Z list for the empty-input dropdown (all listed stocks). Cached 60s.
  if (!q) {
    try {
      const stocks = await listStockSymbols();
      const data = stocks.map((s) => ({ symbol: s.symbol, name: s.name || s.symbol, sector: s.sector, price: null as number | null, changePct: null as number | null, tradedQty: null as number | null }));
      return Response.json({ data, exact: null, total: data.length }, { headers: { "Cache-Control": "no-store" } });
    } catch {
      return Response.json({ data: [], exact: null });
    }
  }

  const found = new Map<string, { symbol: string; name: string; sector: string | null; price: number | null; changePct: number | null; tradedQty: number | null; symbolMatch: boolean }>();

  // Price/change overlay from the live stocks table (all symbols, one query).
  const priceBySymbol = new Map<string, { price: number | null; changePct: number | null; tradedQty: number | null }>();
  try {
    const all = await getAllStocks().catch(() => []);
    for (const r of all) priceBySymbol.set(r.symbol, { price: r.lastTradedPrice || null, changePct: r.percentageChange ?? null, tradedQty: r.totalTradeQuantity || null });
  } catch {}

  // 1) Chart symbol store — symbol prefix + name contains, stocks only.
  try {
    const rows = await searchChartSymbols(q, 40);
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

  // 3) Price overlay (fills nulls from the live stocks snapshot).
  for (const item of found.values()) {
    if (item.price == null) {
      const p = priceBySymbol.get(item.symbol);
      if (p) { item.price = p.price; item.changePct = p.changePct; item.tradedQty = p.tradedQty; }
    }
  }

  const data = [...found.values()]
    .sort((a, b) => Number(b.symbolMatch) - Number(a.symbolMatch) || a.symbol.localeCompare(b.symbol))
    .slice(0, 25);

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
