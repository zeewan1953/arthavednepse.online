import { syncVerifiedDailyBars, type DailyBarRow } from "@/lib/charting/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const SECRET = process.env.CRON_SECRET || "";

function authorized(req: Request): boolean {
  const url = new URL(req.url);
  const q = url.searchParams.get("secret") || "";
  const auth = req.headers.get("authorization") || "";
  const bearer = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  return !!SECRET && (q === SECRET || bearer === SECRET);
}

export async function POST(req: Request) {
  if (!authorized(req)) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  let body: { rows?: DailyBarRow[] } = {};
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "invalid json" }, { status: 400 });
  }
  const rows = Array.isArray(body.rows) ? body.rows : [];
  if (rows.length === 0) {
    return Response.json({ error: "no rows" }, { status: 400 });
  }
  // Force verified source/status
  const prepared = rows.map((r) => ({
    ...r,
    source: "nepse-verified",
    status: "ok" as const,
  }));
  const result = await syncVerifiedDailyBars(prepared);
  return Response.json({
    inserted: result.inserted,
    updated: result.updated,
    skipped: result.skipped,
    failed: result.failed,
    failures: result.failures.slice(0, 20),
    changedCount: result.changed.length,
  });
}
