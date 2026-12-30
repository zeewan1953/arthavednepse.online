import { getNepse, cached, safeNepseCall } from "@/lib/nepse";
import { getMarketSession, getNPTNow } from "@/lib/market-hours";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    // Time-based status is authoritative (NEPSE clock + holidays). NEPSE's own
    // getMarketStatus is only used to enrich, never to override the clock.
    const session = getMarketSession(getNPTNow());
    const isOpen = session !== "closed";
    let extra: any = {};
    try {
      const status = await cached("market-status", 10_000, () =>
        safeNepseCall(() => getNepse().getMarketStatus(), "Market Status"),
      );
      if (status && typeof status === "object") extra = status;
    } catch { /* ignore */ }
    return Response.json({
      ...extra,
      isOpen: isOpen ? "OPEN" : "CLOSE",
      session,
      asOf: new Date().toISOString(),
      source: "calculated",
    });
  } catch (e) {
    // Fallback based on local market hours + holidays
    const session = getMarketSession(getNPTNow());
    const isOpen = session !== "closed";
    return Response.json({
      isOpen: isOpen ? "OPEN" : "CLOSE",
      session,
      asOf: new Date().toISOString(),
      source: "calculated",
    });
  }
}
