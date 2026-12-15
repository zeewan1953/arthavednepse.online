import { computeRelativeStrength } from "@/lib/relative-strength";

import { cached } from "@/lib/nepse";

export const runtime = "nodejs";

export const dynamic = "force-dynamic";

const CACHE_HEADERS = { "Cache-Control": "private, max-age=300, stale-while-revalidate=600" };

/**

 * GET /api/relative-strength

 *

 * Price Relative Strength ranking (stock vs NEPSE index) from stored

 * daily bars. Same response fields per row as before (symbol, close,

 * dayPct, rank, rsScore, rsRating, rsDelta5d, category, beat3m..beat12m,

 * ret3m..ret12m, sector, company_name, tradeDate); new additive fields:

 * asOf, indexAsOf, indexClose, universe, windowCounts, count.

 *

 * Computed once per 5 minutes (SWR cache): daily bars change once a

 * day, so repeat calls are instant. No external/paid source is used.

 */

export async function GET() {

  try {

    const payload = await cached("relative-strength:v3", 300_000, async () => {

      const r = await computeRelativeStrength();

      return {

        success: true,

        asOf: r.asOf,

        indexAsOf: r.indexAsOf,

        indexClose: r.indexClose,

        universe: r.universe,

        excludedCount: r.excludedCount,

        windowCounts: r.windowCounts,

        count: r.rows.length,

        notes: r.notes,

        data: r.rows,

        source: "database:ohlcv_daily-vs-NEPSE",

      };

    });

    return Response.json(payload, { headers: CACHE_HEADERS });

  } catch (e) {

    return Response.json(

      { success: false, error: (e as Error)?.message ?? "Relative strength failed" },

      { status: 502 },

    );

  }

}
