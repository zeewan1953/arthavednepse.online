import { analyzeSymbol } from "@/lib/level-trading/analyze";
import { explainPick } from "@/lib/level-trading/explain";
import { DISCLAIMER_NE } from "@/lib/level-trading/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/level-trading/NABIL
 * Full rulebook analysis for one stock: R1–R8 checklist, zones, evidence,
 * backtest and the plain-Nepali explanation (template or Claude).
 */
export async function GET(_req: Request, ctx: { params: Promise<{ symbol: string }> }) {
  const { symbol } = await ctx.params;
  try {
    const analysis = await analyzeSymbol(symbol);
    const explanation = analysis.pick ? await explainPick(analysis.pick) : null;
    return Response.json(
      { ...analysis, explanation, disclaimer_ne: DISCLAIMER_NE },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    return Response.json({ error: (e as Error)?.message || "analysis failed" }, { status: 500 });
  }
}
