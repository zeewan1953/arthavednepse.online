import { getDailyBars, listStockSymbols } from "@/lib/charting/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

let cache: { at: number; data: any[] } | null = null;
const CACHE_MS = 5 * 60 * 1000;

export async function GET() {
  if (cache && Date.now() - cache.at < CACHE_MS) {
    return Response.json({ rows: cache.data, cached: true });
  }
  const symbols = await listStockSymbols().catch(() => []);
  const rows: any[] = [];
  for (const s of symbols) {
    try {
      const bars = await getDailyBars(s.symbol, 0, 0, 5).catch(() => []);
      if (!bars || bars.length < 2) continue;
      const last = bars[bars.length - 1];
      const prev = bars[bars.length - 2];
      const lastClose = Number(last.close ?? 0);
      const prevClose = Number(prev.close ?? 0);
      const changePct = prevClose ? ((lastClose - prevClose) / prevClose) * 100 : 0;
      rows.push({
        symbol: s.symbol,
        name: s.name,
        sector: s.sector,
        close: Number(last.close ?? 0),
        changePct: Number(changePct.toFixed(2)),
      });
    } catch {
      // skip
    }
  }
  cache = { at: Date.now(), data: rows };
  return Response.json({ rows, cached: false });
}
