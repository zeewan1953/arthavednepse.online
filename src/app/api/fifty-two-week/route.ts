import { getDailyBars, listStockSymbols } from "@/lib/charting/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

let cache: { at: number; data: any[] } | null = null;
const CACHE_MS = 10 * 60 * 1000;

export async function GET() {
  if (cache && Date.now() - cache.at < CACHE_MS) {
    return Response.json({ rows: cache.data, cached: true });
  }
  const symbols = await listStockSymbols().catch(() => []);
  const rows: any[] = [];
  for (const s of symbols) {
    try {
      const bars = await getDailyBars(s.symbol, 0, 0, 260).catch(() => []);
      if (!bars || bars.length === 0) continue;
      const recent = bars.slice(-252);
      const highs = recent.map((b: any) => Number(b.high ?? b.close ?? 0));
      const lows = recent.map((b: any) => Number(b.low ?? b.close ?? 0));
      const hi = Math.max(...highs);
      const lo = Math.min(...lows);
      const last = bars[bars.length - 1];
      rows.push({
        symbol: s.symbol,
        name: s.name,
        sector: s.sector,
        lastClose: Number(last.close ?? 0),
        week52High: hi,
        week52Low: lo,
        bars: recent.length,
      });
    } catch {
      // skip
    }
  }
  cache = { at: Date.now(), data: rows };
  return Response.json({ rows, cached: false });
}
