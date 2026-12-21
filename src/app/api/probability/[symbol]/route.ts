import { getProbabilityForSymbol } from "@/lib/probability/scanner";
import { PROBABILITY_VERSION } from "@/lib/probability/engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/probability/<symbol> — one stock's forecast. */
export async function GET(_req: Request, ctx: { params: Promise<{ symbol: string }> }) {
  try {
    const { symbol } = await ctx.params;
    const forecast = await getProbabilityForSymbol(symbol);
    if (!forecast) {
      return Response.json(
        { error: "No forecast for this symbol", version: PROBABILITY_VERSION },
        { status: 404, headers: { "Cache-Control": "no-store" } },
      );
    }
    return Response.json(
      { forecast, version: PROBABILITY_VERSION },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    return Response.json(
      { error: (e as Error)?.message || "probability lookup failed", version: PROBABILITY_VERSION },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
