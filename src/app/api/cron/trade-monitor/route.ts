import { NextResponse } from "next/server";
import { runMonitorPass } from "@/lib/monitoring/worker";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const header = req.headers.get("authorization") || "";
  const vercelCron = req.headers.get("x-vercel-cron");
  const ok = (secret && header === `Bearer ${secret}`) || vercelCron === "1";
  if (!ok) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const result = await runMonitorPass("cron");
  return NextResponse.json(result);
}

export async function POST(req: Request) {
  return GET(req);
}
