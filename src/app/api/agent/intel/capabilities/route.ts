import { agentAuthorized, unauthorized } from "@/lib/agent/http";
import { capabilityMatrix, DATASETS, INTEL_SOURCES } from "@/lib/agent/intel/datasets";
import type { NextRequest } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/agent/intel/capabilities — what each source can really give. */
export async function GET(req: NextRequest) {
  if (!agentAuthorized(req)) return unauthorized();
  return Response.json({
    ok: true,
    checkedAt: "2026-12-14",
    datasets: Object.values(DATASETS),
    sources: INTEL_SOURCES,
    matrix: capabilityMatrix(),
  });
}
