import { clientKey, rateLimit } from "@/lib/charting/rate-limit";
import { getBrokerDetail } from "@/lib/accumulation/detail";
import type { AdPeriodKey } from "@/lib/accumulation/engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PERIODS: AdPeriodKey[] = ["today", "3d", "7d", "15d", "1m"];

/** GET /api/accumulation/broker?symbol=NABIL&broker=58&period=7d */
export async function GET(req: Request) {
  const limited = rateLimit("accdist-broker", clientKey(req), 600, 60_000);
  if (!limited.ok) return Response.json({ s: "error", errmsg: "Too many requests" }, { status: 429 });
  const url = new URL(req.url);
  const symbol = (url.searchParams.get("symbol") ?? "").trim().toUpperCase();
  const broker = (url.searchParams.get("broker") ?? "").trim();
  if (!symbol || !broker) return Response.json({ s: "error", errmsg: "symbol and broker are required" }, { status: 400 });
  const periodRaw = (url.searchParams.get("period") ?? "7d").toLowerCase();
  const period = (PERIODS.includes(periodRaw as AdPeriodKey) ? periodRaw : "7d") as AdPeriodKey;
  const data = await getBrokerDetail(symbol, broker, period);
  return Response.json({ s: data.hasData ? "ok" : "pending", ...data }, { headers: { "cache-control": "no-store" } });
}
