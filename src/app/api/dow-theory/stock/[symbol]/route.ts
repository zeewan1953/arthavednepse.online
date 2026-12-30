import { NextResponse } from "next/server";
import { getStockCandles, getStockName } from "@/lib/dow-theory-data";
import { analyzeAllTimeframes, DowTf } from "@/lib/dow-theory";

export async function GET(req: Request, { params }: { params: Promise<{ symbol: string }> }) {
  try {
    const { symbol } = await params;
    const sym = decodeURIComponent(symbol).toUpperCase();
    const url = new URL(req.url);
    const tf = (url.searchParams.get("tf") || "1D") as DowTf;
    const candles = await getStockCandles(sym);
    const all = analyzeAllTimeframes(candles);
    const name = await getStockName(sym);
    return NextResponse.json({
      symbol: sym,
      name,
      timeframe: tf,
      analysis: all[tf],
      timeframes: Object.fromEntries((["1D", "1W", "1M", "3M", "1Y"] as DowTf[]).map((t) => [t, all[t]])),
    });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}