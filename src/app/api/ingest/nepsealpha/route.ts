import { runNepseAlphaOnce, getIngestStatus } from "@/lib/ingest/runner";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET/POST /api/ingest/nepsealpha
 *
 * Runs one NEPSE Alpha ingest (cron or manual). With CRON_SECRET set, the
 * caller must send `Authorization: Bearer <secret>`. `GET` without `?run=1`
 * only reports the worker status, so it is safe for monitoring.
 */
async function handle(req: Request) {
  const secret = process.env.CRON_SECRET;
  const url = new URL(req.url);
  const wantsRun = req.method === "POST" || url.searchParams.get("run") === "1";
  if (wantsRun && secret && req.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  if (!wantsRun) {
    return Response.json({ ok: true, workers: getIngestStatus() });
  }
  const result = await runNepseAlphaOnce("api");
  return Response.json({ ok: result.lastError == null && result.rows > 0, worker: result });
}

export async function GET(req: Request) {
  return handle(req);
}

export async function POST(req: Request) {
  return handle(req);
}
