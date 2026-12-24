import { searchChartSymbols, listIndexSymbols, listChartSymbols } from "@/lib/charting/store";
import { clientKey, rateLimit } from "@/lib/charting/rate-limit";
import { cachedJson } from "@/lib/charting/udf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TYPE: Record<string, string> = {
  stock: "stock",
  index: "index",
  sector_index: "index",
  mutual_fund: "mutual_fund",
  debenture: "debenture",
};

/** GET /api/chart/udf/search?query=NAB&limit=30 — symbol search. */
export async function GET(req: Request) {
  const limited = rateLimit("udf-search", clientKey(req), 60, 60_000);
  if (!limited.ok) {
    return Response.json({ s: "error", errmsg: "Too many requests" }, { status: 429 });
  }

  const url = new URL(req.url);
  const query = (url.searchParams.get("query") ?? "").trim();
  const limit = Math.min(Math.max(parseInt(url.searchParams.get("limit") ?? "30", 10) || 30, 1), 100);

  if (!query) {
    // Empty search: cache the full chartable symbol list so opening the
    // TradingView symbol search box is instant instead of re-querying DB.
    const rows = await cachedJson("search:ALL_SYMBOLS", 120_000, () =>
      listChartSymbols(5000).catch(() => []),
    );
    return Response.json(
      rows.map((r) => ({
        symbol: r.symbol,
        full_name: `NEPSE:${r.symbol}`,
        description: r.name,
        exchange: "NEPSE",
        ticker: r.symbol,
        type: TYPE[r.kind] ?? "stock",
        sector: null,
        kind: r.kind,
      })),
      {
        headers: {
          "Cache-Control": "public, max-age=120, s-maxage=300, stale-while-revalidate=600",
        },
      },
    );
  }

  const rows = await cachedJson(`search:${query.toUpperCase()}:${limit}`, 30_000, () =>
    searchChartSymbols(query, limit),
  );

  return Response.json(
    rows.map((r) => ({
      symbol: r.symbol,
      full_name: `NEPSE:${r.symbol}`,
      description: r.name,
      exchange: "NEPSE",
      ticker: r.symbol,
      type: TYPE[r.kind] ?? "stock",
      sector: r.sector ?? null,
      kind: r.kind,
    })),
  );
}
