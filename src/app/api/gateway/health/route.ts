import { gatewayHealth, tickMarketGateway } from "@/lib/gateway/market-gateway";
import { wsStatus } from "@/lib/gateway/ws-server";
import { db } from "@/lib/db";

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
  // Intraday freshness: the newest stored 1-minute candle. A live socket does
  // not prove the candle series is growing, so this is checked separately.
  let intraday: { lastMinuteAt: string | null; symbols: number; ageSec: number | null } = {
    lastMinuteAt: null,
    symbols: 0,
    ageSec: null,
  };
  try {
    const r = await db.execute({
      sql: "SELECT MAX(ts) AS ts, COUNT(DISTINCT symbol) AS symbols FROM intraday_candles WHERE ts > ?",
      args: [Math.floor(Date.now() / 1000) - 86_400],
    });
    const row = r.rows[0] as { ts?: number; symbols?: number } | undefined;
    const ts = Number(row?.ts ?? 0) || 0;
    intraday = {
      lastMinuteAt: ts ? new Date(ts * 1000).toISOString() : null,
      symbols: Number(row?.symbols ?? 0),
      ageSec: ts ? Math.floor(Date.now() / 1000) - ts : null,
    };
  } catch {
    /* health must never fail because of one query */
  }
  return Response.json({ ok: true, ...health, intraday, ws: wsStatus() });
}
