import { NextRequest, NextResponse } from "next/server";
import { acquireCronLock, releaseCronLock } from "@/lib/cron-lock";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  const body = await req.json().catch(() => ({}));
  const action = body.action || "acquire";
  const runId = body.runId || `run-${Date.now()}`;

  if (action === "acquire") {
    const ok = await acquireCronLock(runId);
    return NextResponse.json({ ok, runId });
  }
  if (action === "release") {
    await releaseCronLock(runId);
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ ok: false, error: "Unknown action" }, { status: 400 });
}
