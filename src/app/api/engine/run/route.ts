import { NextResponse } from "next/server";
import { runEngine } from "@/lib/engines/pipeline";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const symbol = url.searchParams.get("symbol");
  if (!symbol) return NextResponse.json({ error: "symbol required" }, { status: 400 });
  const tf = url.searchParams.get("tf") || "1D";
  const result = await runEngine(symbol.toUpperCase(), tf);
  return NextResponse.json(result);
}
