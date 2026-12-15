import { searchChartSymbols, listIndexSymbols, listChartSymbols } from "@/lib/charting/store";
import { clientKey, rateLimit } from "@/lib/charting/rate-limit";
import { cachedJson } from "@/lib/charting/udf";
import { getDataVersion } from "@/lib/charting/store";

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

  if (!query && url.searchParams.get("all") === "1") {
    // Full picker list: every index, then every listed stock.
    const rows = await listChartSymbols(5000).catch(() => []);
    return Response.json(
      rows.map((r) => ({
        symbol: r.symbol,
        full_name: `NEPSE:${r.symbol}`,
        description: r.name,
        exchange: "NEPSE",
        ticker: r.symbol,
        type: TYPE[r.kind] ?? "stock",
        kind: r.kind,
      })),
    );
  }

  if (!query) {
    // Empty search opens with every index first (NEPSE first), then stocks.
    const idx = await listIndexSymbols().catch(() => []);
    return Response.json(
      idx.map((r) => ({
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

  const version = await getDataVersion().catch(() => "unknown");
  const rows = await cachedJson(`search:${query.toUpperCase()}:${limit}:${version}`, 30_000, () =>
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
