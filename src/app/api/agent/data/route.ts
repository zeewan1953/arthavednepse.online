import { agentAuthorized, unauthorized } from "@/lib/agent/http";
import { requestData, type GatewayRequest } from "@/lib/agent/intel/gateway";
import type { NextRequest } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/agent/data — Atharv central gateway (foundation).
 *
 * Same fail-closed guard as every other agent route. Body is a
 * GatewayRequest. The gateway reads the verified store first and only
 * collects live when the caller sets allowCollect and the store is stale.
 * It never writes. Legacy data paths are unchanged.
 */
export async function POST(req: NextRequest) {
  if (!agentAuthorized(req)) return unauthorized();
  const body = (await req.json().catch(() => null)) as GatewayRequest | null;
  if (!body || typeof body !== "object" || typeof (body as GatewayRequest).dataset !== "string") {
    return Response.json({ ok: false, error: "dataset is required" }, { status: 400 });
  }
  const result = await requestData(body);
  return Response.json(result, { status: result.ok ? 200 : 422 });
}

/** GET /api/agent/data — dataset list, for clients and checks. */
export async function GET(req: NextRequest) {
  if (!agentAuthorized(req)) return unauthorized();
  const { SUPPORTED_INTRADAY_MINUTES } = await import("@/lib/agent/intel/gateway");
  return Response.json({
    ok: true,
    provider: "Atharv",
    datasets: ["daily-bars", "intraday", "indices", "floorsheet-meta", "broker-summary", "broker-stock-flow", "corporate-actions"],
    intradayMinutes: SUPPORTED_INTRADAY_MINUTES,
    note: "Stored data first. Live collection only with allowCollect. No writes.",
  });
}
