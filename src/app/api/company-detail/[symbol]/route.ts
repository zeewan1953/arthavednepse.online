import { getFundamental, getNews, getFromSeed, searchFromSeed } from "@/lib/fundamental-source";
import { getDailyBars } from "@/lib/charting/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ symbol: string }> }) {
  const { symbol: raw } = await ctx.params;
  const symbol = decodeURIComponent(raw).toUpperCase();

  // Try seed JSON first
  let fundamental = getFromSeed(symbol);

  // Fallback to DB
  if (!fundamental) {
    fundamental = await getFundamental(symbol);
  }

  if (!fundamental) {
    // Try partial match from seed
    const partial = searchFromSeed(symbol);
    if (partial.length > 0) {
      return Response.json({
        error: `"${symbol}" not found. Did you mean one of these?`,
        suggestions: partial.slice(0, 5).map((r) => r.symbol),
      }, { status: 404 });
    }
    return Response.json({ error: `"${symbol}" not found in fundamentals database` }, { status: 404 });
  }

  const news = await getNews(symbol, 10);

  // 52-week high/low from stored daily bars (same source as Data Name page).
  let week52High: number | null = null;
  let week52Low: number | null = null;
  try {
    const bars = await getDailyBars(symbol, 0, 0, 260);
    if (bars && bars.length > 0) {
      const recent = bars.slice(-252);
      const highs = recent.map((b: any) => Number(b.high ?? b.close ?? 0)).filter((n: number) => Number.isFinite(n));
      const lows = recent.map((b: any) => Number(b.low ?? b.close ?? 0)).filter((n: number) => Number.isFinite(n));
      if (highs.length) week52High = Math.max(...highs);
      if (lows.length) week52Low = Math.min(...lows);
    }
  } catch {
    // chart DB optional: keep null
  }

  const enriched = fundamental ? { ...fundamental, week52High, week52Low } : fundamental;
  return Response.json({ fundamental: enriched, news });
}
