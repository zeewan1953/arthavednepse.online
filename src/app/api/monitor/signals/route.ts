import { NextResponse } from "next/server";
import { scanMercury } from "@/lib/mercury/scanner";
import { analyzeVenus } from "@/lib/venus/smc";
import { classifyRegime } from "@/lib/regime";
import { getCandlesFromDb } from "@/lib/db";
import { runEngine } from "@/lib/engines/pipeline";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const symbol = url.searchParams.get("symbol");
  if (!symbol) return NextResponse.json({ error: "symbol required" }, { status: 400 });
  const tf = url.searchParams.get("tf") || "1D";
  const candles = await getCandlesFromDb(symbol.toUpperCase(), 60).catch(() => []);
  const mercury = scanMercury(symbol.toUpperCase(), candles, tf);
  const venus = analyzeVenus(symbol.toUpperCase(), candles, tf);
  const regime = classifyRegime(symbol.toUpperCase(), candles);
  const engine = await runEngine(symbol.toUpperCase(), tf).catch(() => null);
  return NextResponse.json({
    symbol: symbol.toUpperCase(),
    timeframe: tf,
    candleCount: candles.length,
    mercury,
    venus,
    regime,
    signal: engine?.signal ?? null,
    reasons: engine?.reasons ?? [],
    tradePlan: engine ? { entryZone: null } : null,
  });
}
