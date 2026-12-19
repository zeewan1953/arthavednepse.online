import { NextResponse } from "next/server";
import { analyzeVenus } from "@/lib/venus/smc";
import { getCandlesFromDb } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const symbol = url.searchParams.get("symbol");
  if (!symbol) return NextResponse.json({ error: "symbol required" }, { status: 400 });
  const tf = url.searchParams.get("tf") || "1D";
  const candles = await getCandlesFromDb(symbol.toUpperCase(), 60).catch(() => []);
  const features = analyzeVenus(symbol.toUpperCase(), candles, tf);
  return NextResponse.json({ symbol: symbol.toUpperCase(), timeframe: tf, features, candleCount: candles.length, analyzedAt: Date.now() });
}
