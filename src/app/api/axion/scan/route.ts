import { NextResponse } from "next/server";
import { getAllCandlesGrouped, getIndexDaily } from "@/lib/db";
import { runScan } from "@/lib/scanner2/scan";
import { DEFAULT_CONFIG } from "@/lib/scanner2/types";
import type { Bar } from "@/lib/scanner2/types";

export const dynamic = "force-dynamic";

let _cache: { ts: number; data: any } | null = null;
const CACHE_TTL_MS = 60_000;

export async function GET(req: Request) {
  const refresh = new URL(req.url).searchParams.get("refresh") === "1";
  if (!refresh && _cache && Date.now() - _cache.ts < CACHE_TTL_MS) {
    return NextResponse.json(_cache.data);
  }
  try {
    const grouped = await getAllCandlesGrouped(260);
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
    _cache = { ts: Date.now(), data: out };
    return NextResponse.json(out);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}