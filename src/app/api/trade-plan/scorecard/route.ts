import { getScorecard } from "@/lib/tradePlanLedger";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/trade-plan/scorecard — live transparency scorecard (losses included). */
export async function GET() {
  try {
    const card = await getScorecard();
    return Response.json(card, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return Response.json({ error: (e as Error)?.message || "Scorecard failed" }, { status: 500 });
  }
}
