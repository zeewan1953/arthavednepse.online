import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth-server";
import { runMonitorPass } from "@/lib/monitoring/worker";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const result = await runMonitorPass(`manual:${user.id}`);
  return NextResponse.json(result);
}

export async function POST() {
  return GET();
}
