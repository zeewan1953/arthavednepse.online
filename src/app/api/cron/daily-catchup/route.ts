import { runDailyCatchup } from "@/lib/data-quality/daily-catchup";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * GET /api/cron/daily-catchup?limit=40&dryRun=1
 *
 * Idempotent daily reconciliation: finds sessions the benchmark traded but a
 * stock is missing, reads them from the approved NEPSE history source, writes
 * only validated missing bars, and reports what is still behind.
 *
 * Safe to call at any time; a second concurrent call returns `skipped`.
 * Protected by CRON_SECRET when set.
 */
export async function POST(req: Request) {
  return GET(req);
}

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  const url = new URL(req.url);
  const limit = parseInt(url.searchParams.get("limit") ?? "40", 10) || 40;
  const result = await runDailyCatchup({
    reason: url.searchParams.get("reason") ?? "cron",
    limit,
    dryRun: url.searchParams.get("dryRun") === "1",
  });
  return Response.json({ ...result, ok: result.ok, ts: Date.now() });
}
