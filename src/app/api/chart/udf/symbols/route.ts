import { findSymbol } from "@/lib/charting/store";
import { clientKey, rateLimit } from "@/lib/charting/rate-limit";
import { cachedJson } from "@/lib/charting/udf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const KIND_TO_TYPE: Record<string, string> = {
  stock: "stock",
  index: "index",
  sector_index: "index",
  mutual_fund: "mutual_fund",
  debenture: "debenture",
};

/** GET /api/chart/udf/symbols?symbol=NABIL — UDF symbol info. */
export async function GET(req: Request) {
  const limited = rateLimit("udf-symbols", clientKey(req), 120, 60_000);
  if (!limited.ok) {
    return Response.json({ s: "error", errmsg: "Too many requests" }, { status: 429 });
  }

  const symbol = (new URL(req.url).searchParams.get("symbol") ?? "").trim().toUpperCase();
  if (!symbol) return Response.json({ s: "error", errmsg: "symbol is required" }, { status: 400 });

  const info = await cachedJson(`sym:${symbol}`, 60_000, () => findSymbol(symbol));
  if (!info) return Response.json({ s: "error", errmsg: "Symbol not found" }, { status: 404 });

  return Response.json(
    {
      name: info.symbol,
      ticker: info.symbol,
      description: info.name,
      type: KIND_TO_TYPE[info.kind] ?? "stock",
      session: "1100-1500:123456",
      session_holidays: [],
      timezone: "Asia/Kathmandu",
      exchange: "NEPSE",
      listed_exchange: "NEPSE",
      format: "price",
      currency_code: "NPR",
      minmov: 1,
      pricescale: 100,
      has_intraday: true,
      intraday_multipliers: ["1", "2", "3", "5", "10", "15", "30", "45", "60"],
      has_daily: true,
      has_weekly_and_monthly: true,
      supported_resolutions: ["1", "2", "3", "5", "10", "15", "30", "45", "60", "1D", "1W", "1M"],
      volume_precision: symbol === "NEPSE INDEX" || symbol === "NEPSE" ? 3 : 0,
      visible_plots_set: "ohlcv",
      data_status: "streaming",
      sector: info.sector,
      listed: info.listed,
    },
    {
      headers: {
        "Cache-Control": "public, max-age=60, s-maxage=300, stale-while-revalidate=600",
      },
    },
  );
}
