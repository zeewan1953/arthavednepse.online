import { NextResponse } from "next/server";
import { classifyRegime } from "@/lib/regime";
import { getCandlesFromDb } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const symbol = url.searchParams.get("symbol");
  if (!symbol) return NextResponse.json({ error: "symbol required" }, { status: 400 });
  const candles = await getCandlesFromDb(symbol.toUpperCase(), 60).catch(() => []);
  const result = classifyRegime(symbol.toUpperCase(), candles);
  return NextResponse.json(result);
}
