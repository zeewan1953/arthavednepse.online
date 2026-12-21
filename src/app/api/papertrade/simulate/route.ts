import { NextResponse } from "next/server";
import { simulatePaperTrading } from "@/lib/papertrading/simulate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const symbol = url.searchParams.get("symbol");
  if (!symbol) return NextResponse.json({ error: "symbol required" }, { status: 400 });
  const result = await simulatePaperTrading(symbol.toUpperCase());
  return NextResponse.json(result);
}
