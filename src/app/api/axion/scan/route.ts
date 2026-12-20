import { NextResponse } from "next/server";
import { getAllCandlesGrouped, getIndexDaily } from "@/lib/db";
import { runScan } from "@/lib/scanner2/scan";
import { DEFAULT_CONFIG } from "@/lib/scanner2/types";
import type { Bar } from "@/lib/scanner2/types";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const grouped = await getAllCandlesGrouped();
    const indexRows = await getIndexDaily("NEPSE Index", 400);
    const indexBars: Bar[] = indexRows.map((r) => ({
      date: r.tradeDate, o: r.open, h: r.high, l: r.low, c: r.close, v: r.volume ?? 0,
    }));

    const symbols = Object.entries(grouped).map(([sym, candles]) => ({
      symbol: sym,
      sector: "Unknown",
      bars: candles.map((c) => ({ date: c.tradeDate, o: c.open, h: c.high, l: c.low, c: c.close, v: c.volume })),
      meta: { minTurnover: 0, minPrice: 0 },
    }));

    const out = runScan(symbols, indexBars, DEFAULT_CONFIG);
    return NextResponse.json(out);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}