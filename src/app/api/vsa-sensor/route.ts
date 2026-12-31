import { NextResponse } from "next/server";
import { queryRows, getDailyBars } from "@/lib/charting/store";
import { detectVSA, computeSupportResistance, type Bar } from "@/lib/vsa";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function pct(a: number, b: number): number {
  if (b === 0) return 0;
  return ((a - b) / b) * 100;
}

type DataState = "valid" | "insufficient" | "no_data";

export async function GET() {
  try {
    // Only normal equity shares: no debentures, mutual funds, promoter or
    // preference shares. Those instruments are not analysed by VSA.
    const stocks = (await queryRows(
      `SELECT s.symbol, s.name, s.sector FROM symbols s
        WHERE s.kind = 'stock' AND s.listed IN (1, TRUE) AND s.instrument_type = 'Equity'
          AND LOWER(COALESCE(s.name, '')) NOT LIKE '%promoter%'
          AND LOWER(COALESCE(s.name, '')) NOT LIKE '%promotor%'
          AND LOWER(COALESCE(s.name, '')) NOT LIKE '%preference%'
        ORDER BY s.symbol`,
    )) as Array<{ symbol: string; name: string; sector: string | null }>;
    const indexBars = await getDailyBars("NEPSE INDEX", 0, 0, 30);
    const indexCloseNow = indexBars.length ? (indexBars[indexBars.length - 1].close ?? 0) : 0;
    const indexClose20 = indexBars.length >= 21 ? (indexBars[indexBars.length - 21].close ?? indexCloseNow) : indexCloseNow;

    const rows: any[] = [];
    // Bounded concurrency: process 12 stocks at a time.
    const CONC = 12;
    for (let i = 0; i < stocks.length; i += CONC) {
      const batch = stocks.slice(i, i + CONC);
      const results = await Promise.all(
        batch.map(async (s) => {
          let bars: any[] = [];
          try {
            // Fetch enough history for the full 52-week high/low (252 bars).
            bars = await getDailyBars(s.symbol, 0, 0, 300);
          } catch {
            bars = [];
          }
          if (!bars || bars.length === 0) {
            // Symbol has no real history in any source (old merged/delisted
            // company). Leave it out of the table instead of showing a fake
            // empty row; it is still counted in the report below.
            return null;
          }
          if (bars.length < 5) {
            const last = bars[bars.length - 1];
            return {
              symbol: s.symbol,
              name: s.name,
              sector: s.sector,
              dataState: "insufficient" as DataState,
              ltp: last.close ?? null,
              high52: null,
              low52: null,
              dayHigh: last.high ?? null,
              dayLow: last.low ?? null,
              support: null,
              resistance: null,
              rs: null,
              pattern: "Insufficient data",
              bullish: null,
              pressure: null,
              note: `Only ${bars.length} daily bar(s) available; need at least 5 for VSA.`,
              asOf: last.tradeDate ?? null,
            };
          }
          const vsaBars: Bar[] = bars.map((b) => ({
            date: b.tradeDate,
            open: b.open ?? 0,
            high: b.high ?? 0,
            low: b.low ?? 0,
            close: b.close ?? 0,
            volume: b.volume ?? 0,
          }));
          const vsa = detectVSA(vsaBars);
          const last = vsaBars[vsaBars.length - 1];
          const w52 = vsaBars.slice(-252);
          const high52 = Math.max(...w52.map((b) => b.high));
          const low52 = Math.min(...w52.map((b) => b.low));
          const sr = computeSupportResistance(vsaBars);
          const stockClose20 = vsaBars.length >= 21 ? vsaBars[vsaBars.length - 21].close : last.close;
          const stockRet = pct(last.close, stockClose20);
          const indexRet = pct(indexCloseNow, indexClose20);
          const rsRaw = stockRet - indexRet;
          const rs = Math.max(0, Math.min(100, Math.round(50 + rsRaw * 5)));
          const benchmarkMissing = indexBars.length === 0;
          return {
            symbol: s.symbol,
            name: s.name,
            sector: s.sector,
            dataState: "valid" as DataState,
            ltp: last.close,
            high52,
            low52,
            dayHigh: last.high,
            dayLow: last.low,
            support: sr.support,
            resistance: sr.resistance,
            rs: benchmarkMissing ? null : rs,
            pattern: vsa.label,
            bullish: vsa.bullish,
            pressure: vsa.pressure,
            note: benchmarkMissing ? "Benchmark (NEPSE INDEX) data missing; RS unavailable." : vsa.note,
            asOf: last.date,
            benchmarkMissing,
          };
        }),
      );
      for (const r of results) if (r) rows.push(r);
    }

    const counts = {
      total: stocks.length,
      returned: rows.length,
      valid: rows.filter((r) => r.dataState === "valid").length,
      insufficient: rows.filter((r) => r.dataState === "insufficient").length,
      noData: stocks.length - rows.length,
    };

    return NextResponse.json({ success: true, counts, data: rows });
  } catch (e) {
    return NextResponse.json({ success: false, error: (e as Error)?.message ?? "Failed" }, { status: 500 });
  }
}
