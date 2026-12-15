import { clientKey, rateLimit } from "@/lib/charting/rate-limit";
import { getTopList } from "@/lib/accumulation/service";
import type { AdPeriodKey } from "@/lib/accumulation/engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PERIODS: AdPeriodKey[] = ["today", "3d", "7d", "15d", "1m"];

/**
 * GET /api/accumulation/top?direction=ACCUMULATION&period=7d&limit=5
 * Qualified Top 5 (or fewer) for one direction and session period.
 * Scores are BACKTEST PENDING until walk-forward validation passes.
 */
export async function GET(req: Request) {
  const limited = rateLimit("accdist-top", clientKey(req), 600, 60_000);
  if (!limited.ok) {
    return Response.json({ s: "error", errmsg: "Too many requests" }, { status: 429 });
  }
  const url = new URL(req.url);
  const direction = url.searchParams.get("direction") === "DISTRIBUTION" ? "DISTRIBUTION" : "ACCUMULATION";
  const periodRaw = (url.searchParams.get("period") ?? "7d").toLowerCase();
  const period: AdPeriodKey = (PERIODS.includes(periodRaw as AdPeriodKey) ? periodRaw : "7d") as AdPeriodKey;
  const limit = Math.min(10, Math.max(1, Number(url.searchParams.get("limit") ?? 5) || 5));
  const result = await getTopList({ direction: direction as "ACCUMULATION" | "DISTRIBUTION", period, limit });
  return Response.json({ s: result.ok ? "ok" : "pending", ...result }, { headers: { "cache-control": "no-store" } });
}
