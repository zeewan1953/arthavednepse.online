import { NextResponse } from "next/server";
import { listStockSymbols, getDailyBars, queryRows } from "@/lib/charting/store";
import { isOrdinaryShare } from "@/lib/instrument-filter";
import { computeIct } from "@/lib/ict-analysis/compute";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const symbols = await listStockSymbols();
    const withBars = new Set((await queryRows("SELECT DISTINCT symbol FROM ohlcv_daily")).map((r: any) => String(r.symbol)));
    const eligible = symbols.filter((s) => isOrdinaryShare(s.symbol, s.name) && withBars.has(s.symbol));

    const rows: any[] = [];
    const CONC = 8;
    for (let i = 0; i < eligible.length; i += CONC) {
      const batch = eligible.slice(i, i + CONC);
      const results = await Promise.all(batch.map(async (s) => {
        try {
          const bars = await getDailyBars(s.symbol, 0, 0, 120);
          if (!bars || bars.length < 10) return null;
          const ictBars = bars.map((b) => ({ t: 0, o: b.open ?? 0, h: b.high ?? 0, l: b.low ?? 0, c: b.close ?? 0, v: b.volume }));
          // set t from tradeDate
          bars.forEach((b, idx) => { ictBars[idx].t = Math.floor(Date.parse(b.tradeDate + "T00:00:00Z") / 1000); });
          const a = computeIct(s.symbol, "1D", ictBars);
          const last = bars[bars.length - 1];
          const prev = bars.length >= 2 ? bars[bars.length - 2] : null;
          const change = prev && prev.close != null && last.close != null ? (last.close - prev.close) : null;
          const changePct = prev && prev.close ? ((change! / prev.close) * 100) : null;
          return {
            symbol: s.symbol,
            name: s.name,
            sector: s.sector,
            close: last.close,
            change,
            changePct,
            direction: a.direction,
            mainSignal: a.mainSignal,
            structure: a.structure,
          };
        } catch {
          return null;
        }
      }));
      for (const r of results) if (r) rows.push(r);
    }

    const counts = {
      bullish: rows.filter((r) => r.direction === "Bullish").length,
      bearish: rows.filter((r) => r.direction === "Bearish").length,
      neutral: rows.filter((r) => r.direction === "Neutral").length,
    };

    return NextResponse.json({ success: true, asOf: new Date().toISOString(), count: rows.length, counts, rows });
  } catch (e) {
    return NextResponse.json({ success: false, error: (e as Error)?.message ?? "Failed" }, { status: 500 });
  }
}