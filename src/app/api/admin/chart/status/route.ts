import { isChartAdmin } from "@/lib/charting/admin";
import { status, snapshotStats } from "@/lib/charting/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/admin/chart/status — counts for the chart store only. */
export async function GET(req: Request) {
  if (!isChartAdmin(req)) {
    return Response.json({ error: "Not allowed" }, { status: 403 });
  }
  try {
    const base = await status();
    const snapshots = await snapshotStats().catch(() => []);
    return Response.json({ ...base, snapshots });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
