import { advanceLedger } from "@/lib/tradePlanLedger";
import { getDailyBars } from "@/lib/charting/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/trade-plan/MABEL/advance
 * Advances open ledger plans for this symbol with real bars only.
 */
export async function POST(_req: Request, ctx: { params: Promise<{ symbol: string }> }) {
  const { symbol: raw } = await ctx.params;
  const symbol = decodeURIComponent(raw).toUpperCase();
  const updated = await advanceLedger(async (sym) => {
    if (sym !== symbol) return [];
    const rows = await getDailyBars(sym, 0, Math.floor(Date.now() / 1000), 400).catch(() => []);
    return rows
      .filter((r) => r.close !== null && r.high !== null && r.low !== null)
      .map((r) => ({ date: r.tradeDate, high: r.high!, low: r.low!, close: r.close! }));
  });
  return Response.json({ updated });
}
