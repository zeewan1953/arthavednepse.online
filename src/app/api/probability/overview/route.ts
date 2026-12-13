import { getProbabilityOverview } from "@/lib/probability/scanner";
import { PROBABILITY_VERSION } from "@/lib/probability/engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/probability/overview
 * Full Probability Watchlist. Scores are computed from real daily bars;
 * probabilityPct stays null unless out-of-sample calibration validated it.
 */
export async function GET(req: Request) {
  try {
    const force = new URL(req.url).searchParams.get("force") === "1";
    const overview = await getProbabilityOverview({ force });
    return Response.json(
      { ...overview, version: PROBABILITY_VERSION },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    return Response.json(
      { error: (e as Error)?.message || "probability overview failed", version: PROBABILITY_VERSION },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
