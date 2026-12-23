import { NextResponse } from "next/server";
import { runMonitorPass } from "@/lib/monitoring/worker";
import { isNepseMarketOpen } from "@/lib/market-hours";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const header = req.headers.get("authorization") || "";
  const vercelCron = req.headers.get("x-vercel-cron");
  const ok = (secret && header === `Bearer ${secret}`) || vercelCron === "1";
  if (!ok) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  // Outside trading hours the last price is a closed-session price. Moving the
  // stop or selling on it would be a false exit, so the pass waits.
  if (!isNepseMarketOpen()) return NextResponse.json({ ok: true, skipped: "market closed" });
  const result = await runMonitorPass("cron");
  return NextResponse.json(result);
}

export async function POST(req: Request) {
  return GET(req);
}
