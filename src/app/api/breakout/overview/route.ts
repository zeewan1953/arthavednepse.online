import { loadLatestScan } from "@/lib/level-trading/picksStore";
import { STRATEGY_VERSION } from "@/lib/level-trading/config";
import { rulebookSpec } from "@/lib/level-trading/rulebook";
import { getBreakoutOverview } from "@/lib/breakout0/scanner";
import { BREAKOUT0_VERSION } from "@/lib/breakout0/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/breakout/overview
 *
 * Prompt 1.10 §B/§D: Breakout0's own stored signals (fib/pivot/confluence/
 * volume/filter, breakdown list, FAILED) plus the newest Level Trading scan.
 * Stored results only — never runs a heavy scan on the request path when a
 * stored day exists; response time is measured and returned as `ms`.
 */
export async function GET() {
  const t0 = Date.now();
  try {
    const [scan, breakout] = await Promise.all([
      loadLatestScan(STRATEGY_VERSION).catch(() => null),
      getBreakoutOverview().catch(() => null),
    ]);
    return Response.json(
      {
        scan,
        rulebook: rulebookSpec(),
        breakout,
        source: "stored_scan",
        strategy_version: STRATEGY_VERSION,
        breakout0_version: BREAKOUT0_VERSION,
        ms: Date.now() - t0,
        message_ne: scan || breakout
          ? undefined
          : "अझै कुनै स्क्यान भण्डारण भएको छैन। Level Trading पृष्ठमा स्क्यान चलाउनुहोस्।",
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    return Response.json(
      { error: (e as Error)?.message || "overview failed", strategy_version: STRATEGY_VERSION, ms: Date.now() - t0 },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
