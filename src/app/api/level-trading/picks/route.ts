import { getScan } from "@/lib/level-trading/scanner";
import { STRATEGY_VERSION } from "@/lib/level-trading/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/level-trading/picks?date=YYYY-MM-DD&refresh=1
 * Today's Level Trading picks for the newest stored session.
 * Cached per trading day and strategy version; `refresh=1` re-runs the scan.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const date = url.searchParams.get("date") ?? undefined;
  const refresh = url.searchParams.get("refresh") === "1";
  try {
    const scan = await getScan({ asOf: date, force: refresh });
    return Response.json(scan, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return Response.json(
      { error: (e as Error)?.message || "scan failed", strategy_version: STRATEGY_VERSION },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
