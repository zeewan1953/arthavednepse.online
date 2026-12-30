import { NextResponse } from "next/server";
import { getStocksForIndex, getStockCandlesBatch, getIndexCandles } from "@/lib/dow-theory-data";
import { analyzeAllTimeframes, DowTf } from "@/lib/dow-theory";

export async function GET(req: Request, { params }: { params: Promise<{ name: string }> }) {
  try {
    const { name } = await params;
    const indexName = decodeURIComponent(name);
    const url = new URL(req.url);
    const tf = (url.searchParams.get("tf") || "1D") as DowTf;
    const constituents = await getStocksForIndex(indexName);
    const indexCandles = await getIndexCandles(indexName);
    const indexAll = analyzeAllTimeframes(indexCandles);
    const candleMap = await getStockCandlesBatch(constituents.map((c) => c.symbol));
    const stocks = [];
    for (const c of constituents) {
      const candles = candleMap.get(c.symbol) || [];
      const all = analyzeAllTimeframes(candles);
      const sel = all[tf];
      stocks.push({
        symbol: c.symbol,
        name: c.name,
        sector: c.sector,
        selected: sel,
        timeframes: Object.fromEntries(
          (["1D", "1W", "1M", "3M", "1Y"] as DowTf[]).map((t) => [t, { structure: all[t].structure, strength: all[t].strength, strengthComplete: all[t].strengthComplete }]),
        ),
      });
    }
    let indexAnalysis: any = indexAll[tf];
    if (indexAnalysis.dataStatus !== "ok") {
      const bull = stocks.filter((s) => s.selected.structure === "Bullish").length;
      const bear = stocks.filter((s) => s.selected.structure === "Bearish").length;
      const flat = stocks.length - bull - bear;
      const active = bull + bear;
      const upPct = active > 0 ? bull / active : null;
      const structure = upPct == null ? "Insufficient Data" : upPct >= 0.55 ? "Bullish" : upPct <= 0.45 ? "Bearish" : "Sideways";
      const strength = upPct == null ? null : Math.round((structure === "Bullish" ? upPct : structure === "Bearish" ? 1 - upPct : 0.5) * 100);
      indexAnalysis = {
        ...indexAnalysis,
        structure,
        strength,
        signedStrength: structure === "Bullish" ? strength : structure === "Bearish" ? (strength == null ? null : -strength) : 0,
        strengthComplete: false,
        basis: "constituent-breadth",
        breadth: { total: stocks.length, up: bull, down: bear, flat, upPct },
      };
    }
    return NextResponse.json({
      index: indexName,
      timeframe: tf,
      indexAnalysis,
      indexTimeframes: Object.fromEntries((["1D", "1W", "1M", "3M", "1Y"] as DowTf[]).map((t) => [t, { structure: indexAll[t].structure, strength: indexAll[t].strength }])),
      constituents: {
        total: constituents.length,
        analysed: stocks.filter((s) => s.selected.dataStatus === "ok").length,
        unavailable: stocks.filter((s) => s.selected.dataStatus !== "ok").length,
      },
      stocks,
    });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}