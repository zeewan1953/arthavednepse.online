import { syncLiveOnce, getLiveSyncStatus } from "@/lib/live-sync";
import { isNepseMarketOpen } from "@/lib/market-hours";
import { getArchiveStats } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * GET /api/cron/live-sync
 *
 * Runs one live sync tick on demand — the same code the 30-second background
 * timer in src/instrumentation.ts calls. Every call now also pulls the
 * direct NEPSE index/sub-indices and verifies today's bars against the
 * direct NEPSE live board and the ShareHub public API (latest row per symbol).
 * Only checked bars are written; rejected/disagreeing rows are reported in
 * `result` and in `status`. Protected by CRON_SECRET when set.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const result = await syncLiveOnce("manual");
  const archive = await getArchiveStats().catch(() => null);
  return Response.json({
    ok: !result.error,
    marketOpen: isNepseMarketOpen(),
    result,
    status: getLiveSyncStatus(),
    archive,
    sources: {
      nepseDirect: "@rumess/nepse-api (live board + index/sub-indices)",
      sharehubPublic: "sharehubnepal.com/data/api/v1/price-history (page 1 check) + full history via scripts/collect-sharehub-history2.mjs",
      note: "ShareHub broker detail endpoints return 401 (paid). They are not bypassed and not faked.",
    },
  });
}
