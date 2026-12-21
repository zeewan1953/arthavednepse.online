import { getAgent } from "@/lib/agent/agent";
import { readControl } from "@/lib/agent/control";
import { computeFreshness } from "@/lib/agent/freshness";
import { readHeartbeat, workerAlive } from "@/lib/agent/heartbeat";
import { agentAuthorized, unauthorized } from "@/lib/agent/http";
import { loadRegistry, runnableSources } from "@/lib/agent/registry";
import { readState } from "@/lib/agent/state";
import type { NextRequest } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/agent/status — health, freshness, controls, worker heartbeat, jobs. */
export async function GET(req: NextRequest) {
  if (!agentAuthorized(req)) return unauthorized();
  const agent = await getAgent();
  const now = Date.now();
  const [health, registry, states, control, heartbeat] = await Promise.all([
    agent.health(),
    loadRegistry().catch(() => null),
    readState(),
    readControl(),
    readHeartbeat(),
  ]);

  return Response.json({
    ok: health.ok,
    health,
    worker: {
      alive: workerAlive(heartbeat, now, 120_000),
      heartbeat,
    },
    control,
    freshness: computeFreshness(registry, states, now),
    registry: registry
      ? {
          updatedAt: registry.updatedAt,
          total: registry.sources.length,
          runnable: runnableSources(registry).map((s) => s.id),
          sources: registry.sources,
        }
      : null,
    jobs: states,
  });
}
