import { fetchNepseInsights, nepseInsightsToLiveRows, nepseInsightsTotals } from "@/lib/nepseinsights";
import { jsonCompressed } from "@/lib/http/json";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const data = await fetchNepseInsights();
  if (!data) {
    return jsonCompressed({ ok: false, error: "nepseinsights fetch failed", rows: [] }, { status: 502 });
  }
  const rows = nepseInsightsToLiveRows(data);
  const totals = nepseInsightsTotals(data);
  return jsonCompressed({
    ok: true,
    source: "nepseinsights",
    count: rows.length,
    snapTs: totals.snapTs,
    totals: { volume: totals.volume, turnover: totals.turnover, transactions: totals.transactions },
    rows,
  });
}