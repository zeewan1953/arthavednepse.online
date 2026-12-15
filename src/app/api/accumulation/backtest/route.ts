import { clientKey, rateLimit } from "@/lib/charting/rate-limit";
import { refreshBacktest, latestBacktestVerdict } from "@/lib/accumulation/backtest";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET  /api/accumulation/backtest — latest cached verdict (fast).
 * POST /api/accumulation/backtest — run a fresh walk-forward backtest.
 */
export async function GET(req: Request) {
  const limited = rateLimit("accdist-backtest", clientKey(req), 120, 60_000);
  if (!limited.ok) return Response.json({ s: "error", errmsg: "Too many requests" }, { status: 429 });
  const latest = await latestBacktestVerdict().catch(() => null);
  if (!latest) {
    return Response.json({
      s: "pending",
      status: "pending",
      verdict: "backtest pending",
      missing: ["No backtest has run yet. POST to run the walk-forward backtest."],
    }, { headers: { "cache-control": "no-store" } });
  }
  return Response.json({ s: "ok", ...latest.report }, { headers: { "cache-control": "no-store" } });
}

export async function POST(req: Request) {
  const limited = rateLimit("accdist-backtest-run", clientKey(req), 10, 60_000);
  if (!limited.ok) return Response.json({ s: "error", errmsg: "Too many requests" }, { status: 429 });
  const report = await refreshBacktest();
  return Response.json({ s: "ok", ...report }, { headers: { "cache-control": "no-store" } });
}
