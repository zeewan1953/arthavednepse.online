import { getAgent } from "@/lib/agent/agent";
import { readControl } from "@/lib/agent/control";
import { agentAuthorized, unauthorized } from "@/lib/agent/http";
import { dbLeaseStore } from "@/lib/agent/lock";
import { tryAcquire, tryRelease } from "@/lib/agent/lock-core";
import { notifyFailure } from "@/lib/agent/notify";
import { loadRegistry } from "@/lib/agent/registry";
import { applyScheduleOverrides } from "@/lib/agent/learning/engine";
import { readState } from "@/lib/agent/state";
import { runTick, type TickSummary } from "@/lib/agent/tick";
import type { NextRequest } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * POST /api/agent/tick — one scheduler tick, called by the worker every 15s.
 *
 * Safety:
 *  - dry run unless the caller sends dryRun:false AND AGENT_ALLOW_WRITES=1;
 *  - one tick at a time (lease), so two workers cannot overlap;
 *  - paused sources and paused-all are respected;
 *  - a failure notification never breaks the tick.
 */
export async function POST(req: NextRequest) {
  if (!agentAuthorized(req)) return unauthorized();
  const body = await req.json().catch(() => ({}));

  const writesAllowed = process.env.AGENT_ALLOW_WRITES === "1";
  const dryRun = body?.dryRun === false && writesAllowed ? false : true;
  const maxRuns = Math.min(Math.max(Number(body?.maxRuns) || 3, 1), 10);

  const owner = `tick-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
  const acquired = await tryAcquire(dbLeaseStore, "worker:tick", owner, 5 * 60_000).catch(() => false);
  if (!acquired) {
    return Response.json({ ok: false, busy: true, error: "another tick is running" }, { status: 409 });
  }

  try {
    const agent = await getAgent();
    const control = await readControl();
    const summary: TickSummary = await runTick(
      control,
      {
        now: () => Date.now(),
        loadRegistry: async () => applyScheduleOverrides(await loadRegistry()),
        getState: readState,
        runSource: (id, opts) => agent.runSource(id, opts),
        notify: async (s) => {
          const webhook = process.env.AGENT_NOTIFY_WEBHOOK;
          const result = await notifyFailure(
            {
              kind: "agent-tick",
              ok: false,
              failed: s.failed,
              stale: s.stale,
              summary: `failed: ${s.failed.join(", ") || "none"}; stale: ${s.stale.join(", ") || "none"}`,
              at: new Date().toISOString(),
            },
            { webhookUrl: webhook, minFailures: Number(process.env.AGENT_NOTIFY_MIN_FAILURES ?? 1) },
          );
          return { sent: result.sent, error: result.error ?? result.skipped };
        },
        minFailures: Number(process.env.AGENT_NOTIFY_MIN_FAILURES ?? 1),
      },
      { dryRun, maxRuns },
    );

    return Response.json({ ok: summary.ok, dryRun, writesAllowed, summary });
  } catch (e) {
    return Response.json(
      { ok: false, dryRun, error: (e as Error)?.message ?? "tick failed" },
      { status: 500 },
    );
  } finally {
    await tryRelease(dbLeaseStore, "worker:tick", owner).catch(() => false);
  }
}
