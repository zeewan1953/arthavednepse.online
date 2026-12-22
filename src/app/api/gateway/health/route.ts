import { gatewayHealth, tickMarketGateway } from "@/lib/gateway/market-gateway";
import { wsStatus } from "@/lib/gateway/ws-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/gateway/health — gateway state, transport status and per-provider
 * health. Read-only. It never fetches from a provider.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const tick = new URL(req.url).searchParams.get("tick") === "1";
  if (tick && secret && req.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  if (tick) await tickMarketGateway();
  const health = await gatewayHealth();
  return Response.json({ ok: true, ...health, ws: wsStatus() });
}
