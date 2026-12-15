import { readAudit, verifyAudit } from "@/lib/agent/healing/audit";
import { agentAuthorized, unauthorized } from "@/lib/agent/http";
import type { NextRequest } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/agent/audit?limit=100 — self-healing audit entries plus chain check. */
export async function GET(req: NextRequest) {
  if (!agentAuthorized(req)) return unauthorized();
  const limit = Math.min(Math.max(Number(req.nextUrl.searchParams.get("limit")) || 100, 1), 1000);
  const [entries, integrity] = await Promise.all([readAudit(undefined, limit), verifyAudit()]);
  return Response.json({ ok: integrity.ok, integrity, entries });
}
