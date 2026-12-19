import { NextResponse } from "next/server";
import { scanMercury } from "@/lib/mercury/scanner";
import { getCandlesFromDb } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const symbol = url.searchParams.get("symbol");
  if (!symbol) {
    return NextResponse.json({ error: "symbol required" }, { status: 400 });
  }
  const tf = url.searchParams.get("tf") || "1D";
  const candles = await getCandlesFromDb(symbol.toUpperCase(), 60).catch(() => []);
  const events = scanMercury(symbol.toUpperCase(), candles, tf);
  return NextResponse.json({ symbol: symbol.toUpperCase(), timeframe: tf, events, candleCount: candles.length, scannedAt: Date.now() });
}
