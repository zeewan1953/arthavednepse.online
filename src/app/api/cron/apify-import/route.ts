import { importApifyDataset } from "@/lib/apify/importer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/cron/apify-import?dataset=<id>
 *
 * Import one Apify dataset into data/historical_market.db (apify_* tables).
 * Protected by CRON_SECRET when set. Vercel Cron calls this every 15 minutes
 * during the NEPSE session (see vercel.json), so fresh crawls land in the DB
 * automatically while the market is open. Also safe to call manually.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const dataset = new URL(req.url).searchParams.get("dataset") ?? process.env.APIFY_DATASET ?? "";
  if (!dataset) {
    return Response.json({ ok: false, error: "No dataset id (pass ?dataset= or set APIFY_DATASET)" }, { status: 400 });
  }

  try {
    const result = await importApifyDataset(dataset);
    return Response.json({ ok: result.status === "ok", ...result });
  } catch (e) {
    return Response.json({ ok: false, error: (e as Error).message }, { status: 500 });
  }
}
