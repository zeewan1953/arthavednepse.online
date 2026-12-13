import { runBacktestReport, readSavedReport } from "@/lib/level-trading/report";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * GET /api/admin/level-trading/backtest            → saved report
 * GET /api/admin/level-trading/backtest?run=1&max=120 → new walk-forward run
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const run = url.searchParams.get("run") === "1";
  if (!run) {
    const saved = readSavedReport();
    return Response.json({ report: saved }, { headers: { "Cache-Control": "no-store" } });
  }
  const max = Number(url.searchParams.get("max") ?? 0) || undefined;
  try {
    const report = await runBacktestReport({ maxSymbols: max });
    return Response.json({ report }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return Response.json({ error: (e as Error)?.message || "backtest failed" }, { status: 500 });
  }
}
