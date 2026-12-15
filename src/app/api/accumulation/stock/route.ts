import { clientKey, rateLimit } from "@/lib/charting/rate-limit";
import { getStockDetail } from "@/lib/accumulation/detail";
import { persistStockDecision } from "@/lib/accumulation/service";
import type { AdPeriodKey } from "@/lib/accumulation/engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PERIODS: AdPeriodKey[] = ["today", "3d", "7d", "15d", "1m"];

/** GET /api/accumulation/stock?symbol=NABIL&period=7d */
export async function GET(req: Request) {
  const limited = rateLimit("accdist-stock", clientKey(req), 600, 60_000);
  if (!limited.ok) return Response.json({ s: "error", errmsg: "Too many requests" }, { status: 429 });
  const url = new URL(req.url);
  const symbol = (url.searchParams.get("symbol") ?? "").trim().toUpperCase();
  if (!symbol) return Response.json({ s: "error", errmsg: "symbol is required" }, { status: 400 });
  const periodRaw = (url.searchParams.get("period") ?? "7d").toLowerCase();
  const period = (PERIODS.includes(periodRaw as AdPeriodKey) ? periodRaw : "7d") as AdPeriodKey;
  const data = await getStockDetail(symbol, period);
  if (data.hasData) {
    await persistStockDecision(symbol, period).catch(() => false);
  }
  return Response.json({ s: data.hasData ? "ok" : "pending", ...data }, { headers: { "cache-control": "no-store" } });
}
