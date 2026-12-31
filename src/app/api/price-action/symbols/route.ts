import { listStockSymbols, queryRows } from "@/lib/charting/store";
import { isOrdinaryShare } from "@/lib/instrument-filter";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const q = (url.searchParams.get("q") ?? "").toUpperCase().trim();
  try {
    const symbols = await listStockSymbols();
    // Only symbols that actually have daily bars (no fake/delisted/no-data rows).
    const withBars = new Set(
      (await queryRows("SELECT DISTINCT symbol FROM ohlcv_daily")).map((r: any) => String(r.symbol)),
    );
    const eligible = symbols.filter((s) =>
      isOrdinaryShare(s.symbol, s.name) && withBars.has(s.symbol),
    );
    const filtered = q ? eligible.filter((s) => s.symbol.includes(q)) : eligible;
    return Response.json({
      symbols: filtered.map((s) => ({ symbol: s.symbol, name: s.name, sector: s.sector })),
      total: filtered.length,
    });
  } catch (e) {
    return Response.json({ error: (e as Error)?.message ?? "Failed" }, { status: 502 });
  }
}