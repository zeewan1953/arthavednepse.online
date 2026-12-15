import { agentAuthorized, unauthorized } from "@/lib/agent/http";
import { loadRegistry, RegistryError, removeSource, setEnabled, upsertSource } from "@/lib/agent/registry";
import type { NextRequest } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/agent/sources — every registered source. */
export async function GET(req: NextRequest) {
  if (!agentAuthorized(req)) return unauthorized();
  const reg = await loadRegistry();
  return Response.json({ ok: true, updatedAt: reg.updatedAt, sources: reg.sources });
}

/** POST /api/agent/sources — add a website, or replace the entry with the same id. */
export async function POST(req: NextRequest) {
  if (!agentAuthorized(req)) return unauthorized();
  try {
    const body = await req.json();
    const saved = await upsertSource(body);
    return Response.json({ ok: true, source: saved }, { status: 201 });
  } catch (e) {
    const status = e instanceof RegistryError ? 400 : 500;
    return Response.json({ ok: false, error: (e as Error)?.message ?? "save failed" }, { status });
  }
}

/** PATCH /api/agent/sources — { id, enabled }. */
export async function PATCH(req: NextRequest) {
  if (!agentAuthorized(req)) return unauthorized();
  try {
    const body = await req.json();
    const id = String(body?.id ?? "");
    if (!id) return Response.json({ ok: false, error: "id is required" }, { status: 400 });
    const saved = await setEnabled(id, body?.enabled !== false);
    return Response.json({ ok: true, source: saved });
  } catch (e) {
    const status = e instanceof RegistryError ? 404 : 500;
    return Response.json({ ok: false, error: (e as Error)?.message ?? "update failed" }, { status });
  }
}

/** DELETE /api/agent/sources?id=... */
export async function DELETE(req: NextRequest) {
  if (!agentAuthorized(req)) return unauthorized();
  const id = req.nextUrl.searchParams.get("id") ?? "";
  if (!id) return Response.json({ ok: false, error: "id is required" }, { status: 400 });
  const removed = await removeSource(id);
  return Response.json({ ok: removed }, { status: removed ? 200 : 404 });
}
