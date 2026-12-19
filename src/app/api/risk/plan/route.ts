import { NextResponse } from "next/server";
import { computePositionSize } from "@/lib/risk/position";
import { buildTradePlan } from "@/lib/risk/trade";
import { checkSlippage } from "@/lib/risk/slippage";
import { getCandlesFromDb } from "@/lib/db";
import { classifyRegime } from "@/lib/regime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const symbol = url.searchParams.get("symbol");
  if (!symbol) return NextResponse.json({ error: "symbol required" }, { status: 400 });
  const entry = Number(url.searchParams.get("entry"));
  const sl = Number(url.searchParams.get("sl"));
  const capital = Number(url.searchParams.get("capital") ?? 100000);
  const riskPct = Number(url.searchParams.get("riskPct") ?? 1);
  if (!entry || !sl) return NextResponse.json({ error: "entry and sl required" }, { status: 400 });

  const candles = await getCandlesFromDb(symbol.toUpperCase(), 30).catch(() => []);
  const regime = classifyRegime(symbol.toUpperCase(), candles);
  const atr = regime.atr;
  const plan = buildTradePlan({ entryPrice: entry, stopLoss: sl, atr });
  const position = computePositionSize({ availableCapital: capital, riskPercent: riskPct, entryPrice: entry, stopLoss: sl, atr });
  const slippage = checkSlippage({ expectedPrice: entry, actualPrice: entry, maxSlippagePct: 0.5, availableVolume: candles.length ? candles[candles.length - 1].volume : 0, orderSize: position.positionSize, duplicate: false });

  return NextResponse.json({ symbol: symbol.toUpperCase(), plan, position, slippage, regime: regime.regime });
}
