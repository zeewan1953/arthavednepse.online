import { NextResponse } from "next/server";
import { captureDailySnapshot } from "@/lib/signal-backtest";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret && request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }
  const start = Date.now();
  const date = new URL(request.url).searchParams.get("date") || undefined;
  try {
    const result = await captureDailySnapshot(date);
    return NextResponse.json({
      success: true,
      ...result,
      duration: Date.now() - start,
      ts: Date.now(),
    });
  } catch (err) {
    return NextResponse.json({
      success: false,
      error: String(err),
      duration: Date.now() - start,
      ts: Date.now(),
    }, { status: 500 });
  }
}
