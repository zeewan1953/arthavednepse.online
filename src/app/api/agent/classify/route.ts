import { classifyBody } from "@/lib/agent/classify";
import { agentAuthorized, unauthorized } from "@/lib/agent/http";
import { defaultFetch, detectBlock, fetchText, robotsAllows } from "@/lib/agent/net";
import type { NextRequest } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * POST /api/agent/classify — { url }
 * Reads one page and reports what kind of data it has. No extraction, no write.
 */
export async function POST(req: NextRequest) {
  if (!agentAuthorized(req)) return unauthorized();
  const body = await req.json().catch(() => ({}));
  const url = String(body?.url ?? "");
  if (!/^https?:\/\//i.test(url)) {
    return Response.json({ ok: false, error: "send a full http(s) url" }, { status: 400 });
  }

  const target = new URL(url);
  let robotsTxt: string | null = null;
  try {
    const robots = await fetchText(defaultFetch, `${target.origin}/robots.txt`, { timeoutMs: 8_000 });
    if (robots.status === 200) robotsTxt = robots.body;
  } catch {
    // No robots.txt answer: continue. Access checks below still apply.
  }
  if (!robotsAllows(robotsTxt, target.pathname + target.search)) {
    return Response.json({ ok: false, error: "robots.txt disallows this path for the agent" }, { status: 403 });
  }

  try {
    const res = await fetchText(defaultFetch, url, { timeoutMs: 15_000 });
    const block = detectBlock(res.status, res.body);
    if (block) {
      return Response.json({ ok: false, blocked: block.kind, error: block.message }, { status: 403 });
    }
    const classification = classifyBody({ url, status: res.status, contentType: res.contentType, body: res.body });
    return Response.json({ ok: true, dryRun: true, classification });
  } catch (e) {
    return Response.json({ ok: false, error: (e as Error)?.message ?? "fetch failed" }, { status: 502 });
  }
}
