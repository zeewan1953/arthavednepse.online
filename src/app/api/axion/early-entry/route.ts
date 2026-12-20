import { NextResponse } from "next/server";
import { getAllCandlesGrouped, getIndexDaily } from "@/lib/db";
import { evaluateEarlyEntry, type EarlyBar } from "@/lib/signals/earlyEntry";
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
    const indexBars: EarlyBar[] = indexRows.map((r) => ({
      date: r.tradeDate, open: r.open, high: r.high, low: r.low, close: r.close, volume: r.volume ?? 0,
    }));

    const items: any[] = [];
    for (const [sym, candles] of Object.entries(grouped)) {
      const bars: EarlyBar[] = candles.map((c) => ({
        date: c.tradeDate, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume, turnover: c.close * c.volume,
      }));
      if (bars.length < 60) continue;
      const res = evaluateEarlyEntry({ symbol: sym, bars, indexBars, timeframe: "1D" });
      const a = res.assessment;
      if (!a) continue;
      if (a.state === "NO_SETUP" || a.state === "INVALIDATED" || a.state === "STALE_DATA") continue;
      items.push({
        symbol: sym,
        state: a.state,
        label: a.label,
        stage: a.stage,
        close: a.close,
        resistance: a.resistance,
        stopLoss: a.stopLoss,
        target1: a.target1,
        rr: a.rr,
        score: a.score,
        regime: a.regime,
        suggestedRiskPct: a.suggestedRiskPct,
        reasons: a.reasons,
        blockers: a.blockers,
        timeline: a.timeline,
      });
    }
    items.sort((a, b) => b.score - a.score || b.stage - a.stage);
    const out = { count: items.length, items: items.slice(0, 40) };
    _cache = { ts: Date.now(), data: out };
    return NextResponse.json(out);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}