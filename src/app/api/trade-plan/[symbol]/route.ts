import { assemblePlanInput } from "@/lib/tradePlanServer";
import { getNepse, safeNepseCall } from "@/lib/nepse";
import { buildTradePlan, scenariosFor } from "@/lib/tradePlan";
import { generateNepaliAnalysis } from "@/lib/nepaliAnalysis";
import { recordPlan, recordVerdict } from "@/lib/tradePlanLedger";
import { explainPlan } from "@/lib/planExplain";
import { buildSynthesis } from "@/lib/aiSynthesis";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/trade-plan/MABEL
 * Returns the full structured v2 plan (JSON) plus the existing Nepali text.
 * All numbers are deterministic from real stored candles. The explanation
 * layer (Claude when ANTHROPIC_API_KEY is set, otherwise the deterministic
 * Nepali template) only explains the JSON; it never changes a number.
 * Prompt 1.10 §C: also returns the synthesis verdict (`synthesis`), which
 * reads ONLY the stored outputs of Level Trading / Breakout0 plus its own
 * modules, and logs every verdict for 5/10/20-day scoring.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ symbol: string }> }) {
  const t0 = Date.now();
  const { symbol: raw } = await ctx.params;
  const symbol = decodeURIComponent(raw).toUpperCase();
  try {
    // For the NEPSE index, prefer the live index value so the analysis
    // reflects the current market instead of yesterday's close.
    let liveLtp: number | null = null;
    if (symbol === "NEPSE INDEX" || symbol === "NEPSE") {
      try {
        const nepse = getNepse();
        const idx = await safeNepseCall(() => nepse.getNepseIndex(), "NEPSE Index");
        const nepseIndex = Array.isArray(idx) ? idx.find((i: any) => i?.index === "NEPSE Index") : idx;
        const v = nepseIndex?.currentValue ?? nepseIndex?.close;
        if (typeof v === "number" && v > 0) liveLtp = v;
      } catch { /* fall back to stored bars */ }
    }
    const input = await assemblePlanInput(symbol, liveLtp);
    const plan = buildTradePlan(input);
    // Track every OK plan live (losses included) in the ledger.
    await recordPlan(plan).catch(() => null);
    const scenarios = scenariosFor(plan);
    const nepaliText =
      plan.signal && plan.ltp
        ? generateNepaliAnalysis(symbol, plan.securityName, plan.ltp, plan.signal, input.day52High, input.day52Low)
        : null;
    const explanation = plan.status === "NO_DATA" ? null : await explainPlan(plan).catch(() => null);
    const synthesis = plan.status === "NO_DATA" ? null : await buildSynthesis(symbol, plan).catch(() => null);
    if (synthesis) await recordVerdict(synthesis).catch(() => null);
    return Response.json(
      { plan, scenarios, nepaliText, explanation, synthesis, ms: Date.now() - t0 },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    return Response.json({ error: (e as Error)?.message || "Trade plan failed", ms: Date.now() - t0 }, { status: 500 });
  }
}
