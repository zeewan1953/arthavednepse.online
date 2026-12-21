import { agentAuthorized, unauthorized } from "@/lib/agent/http";
import { decideRecommendation, readLearning, type DecisionAction } from "@/lib/agent/learning/engine";
import { loadRegistry } from "@/lib/agent/registry";
import type { NextRequest } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/agent/learning?sourceId=... — memory, stats, patterns, recommendations. */
export async function GET(req: NextRequest) {
  if (!agentAuthorized(req)) return unauthorized();
  const sourceId = req.nextUrl.searchParams.get("sourceId") ?? "";
  if (!sourceId) {
    const reg = await loadRegistry().catch(() => null);
    const rows = [];
    for (const source of (reg?.sources ?? []).filter((s) => s.managedBy === "agent")) {
      const view = await readLearning(source.id);
      rows.push({
        sourceId: source.id,
        observations: view.memory.observations.length,
        verified: view.stats.verified,
        successRate: Math.round(view.stats.successRate * 100) / 100,
        patterns: view.memory.patterns.length,
        openRecommendations: view.memory.recommendations.filter((r) => r.status === "proposed").length,
        scheduleOverride: view.overrides[source.id]?.intervalMinutes ?? null,
      });
    }
    return Response.json({ ok: true, sources: rows });
  }

  const view = await readLearning(sourceId);
  return Response.json({
    ok: true,
    sourceId,
    stats: view.stats,
    patterns: view.memory.patterns,
    recommendations: view.memory.recommendations,
    observations: view.memory.observations.slice(-50),
    scheduleOverride: view.overrides[sourceId] ?? null,
  });
}

/**
 * POST /api/agent/learning
 * Body: { action: "approve" | "reject" | "disable" | "rollback", sourceId, recommendationId }
 */
export async function POST(req: NextRequest) {
  if (!agentAuthorized(req)) return unauthorized();
  const body = await req.json().catch(() => ({}));
  const action = String(body?.action ?? "") as DecisionAction;
  const sourceId = String(body?.sourceId ?? "");
  const recommendationId = String(body?.recommendationId ?? "");
  if (!["approve", "reject", "disable", "rollback"].includes(action)) {
    return Response.json({ ok: false, error: "unknown action" }, { status: 400 });
  }
  if (!sourceId || !recommendationId) {
    return Response.json({ ok: false, error: "sourceId and recommendationId are required" }, { status: 400 });
  }
  try {
    const result = await decideRecommendation(sourceId, recommendationId, action);
    return Response.json({ ok: true, ...result });
  } catch (e) {
    return Response.json({ ok: false, error: (e as Error)?.message ?? "decision failed" }, { status: 400 });
  }
}
