import { applyAction, isPaused, readControl, type ControlAction } from "@/lib/agent/control";
import { agentAuthorized, unauthorized } from "@/lib/agent/http";
import { loadRegistry } from "@/lib/agent/registry";
import type { NextRequest } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/agent/control — current pause state plus per-source flags. */
export async function GET(req: NextRequest) {
  if (!agentAuthorized(req)) return unauthorized();
  const control = await readControl();
  const reg = await loadRegistry().catch(() => null);
  const sources = (reg?.sources ?? [])
    .filter((s) => s.managedBy === "agent")
    .map((s) => ({ id: s.id, name: s.name, enabled: s.enabled, paused: isPaused(control, s.id) }));
  return Response.json({ ok: true, control, sources });
}

/** POST /api/agent/control — { action, sourceId? }. */
export async function POST(req: NextRequest) {
  if (!agentAuthorized(req)) return unauthorized();
  const body = await req.json().catch(() => ({}));
  const action = String(body?.action ?? "") as ControlAction;
  const allowed: ControlAction[] = ["pause-all", "resume-all", "pause", "resume"];
  if (!allowed.includes(action)) {
    return Response.json({ ok: false, error: `action must be one of ${allowed.join(", ")}` }, { status: 400 });
  }
  try {
    const control = await applyAction(await readControl(), action, body?.sourceId ? String(body.sourceId) : undefined);
    return Response.json({ ok: true, control });
  } catch (e) {
    return Response.json({ ok: false, error: (e as Error)?.message ?? "control failed" }, { status: 400 });
  }
}
