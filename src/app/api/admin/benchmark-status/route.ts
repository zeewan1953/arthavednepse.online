import { isChartAdmin } from "@/lib/charting/admin";
import { benchmarkStatus } from "@/lib/gateway/benchmark";
import { queryRows } from "@/lib/charting/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/admin/benchmark-status
 *
 * Read-only audit of the NEPSE benchmark rows: which spellings exist, which
 * one ranking reads, and how far the others lag. Nothing is changed.
 */
export async function GET(req: Request) {
  if (!isChartAdmin(req)) return Response.json({ error: "Not allowed" }, { status: 403 });
  const latest = await queryRows(
    `SELECT MAX(trade_date) d FROM ohlcv_daily WHERE UPPER(symbol) = 'NEPSE INDEX'`,
  );
  const expected = latest[0]?.d ? String(latest[0].d) : null;
  const status = await benchmarkStatus(expected);
  return Response.json({ ok: true, ...status });
}
