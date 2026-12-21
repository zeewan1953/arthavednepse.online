import { NextResponse } from "next/server";
import { scanMercury } from "@/lib/mercury/scanner";
import { detectSignal, marketTrend, MERCURY_CONFIG } from "@/lib/mercury/strategy";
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
  const [candles, indexCandles] = await Promise.all([
    getCandlesFromDb(symbol.toUpperCase(), 320).catch(() => []),
    getCandlesFromDb("NEPSE", 320).catch(() => []),
  ]);
  const events = scanMercury(symbol.toUpperCase(), candles.slice(-60), tf);
  const bars = candles.map((c) => ({ date: c.tradeDate, o: c.open, h: c.high, l: c.low, c: c.close, v: c.volume ?? 0 }));
  const idx = indexCandles.map((c) => ({ date: c.tradeDate, o: c.open, h: c.high, l: c.low, c: c.close, v: c.volume ?? 0 }));
  const strategy = detectSignal(symbol.toUpperCase(), "", bars, marketTrend(idx), MERCURY_CONFIG);
  return NextResponse.json({ symbol: symbol.toUpperCase(), timeframe: tf, events, strategy, candleCount: candles.length, scannedAt: Date.now() });
}
