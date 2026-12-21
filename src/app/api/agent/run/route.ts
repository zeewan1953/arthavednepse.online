import { getAgent } from "@/lib/agent/agent";
import { agentAuthorized, unauthorized } from "@/lib/agent/http";
import type { NextRequest } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * POST /api/agent/run
 *
 * Body (all optional): { sourceId, due, dryRun, force }.
 *  - sourceId: run one source.
 *  - due: run every source whose schedule is due (used by the worker).
 *  - dryRun: extract and validate, write nothing. Default true.
 *  - force: ignore schedule, rate cap, market guard and hash.
 */
export async function POST(req: NextRequest) {
  if (!agentAuthorized(req)) return unauthorized();
  const body = await req.json().catch(() => ({}));
  const dryRun = body?.dryRun !== false;
  const force = body?.force === true;
  const agent = await getAgent();

  if (body?.sourceId) {
    const result = await agent.runSource(String(body.sourceId), { dryRun, force });
    return Response.json({ ok: result.status !== "failed", dryRun, result });
  }

  const results = await agent.runDue({ dryRun, force });
  return Response.json({
    ok: results.every((r) => r.status !== "failed"),
    dryRun,
    count: results.length,
    results,
  });
}
