import { findSymbol, getDailyBars } from "@/lib/charting/store";
import { clientKey, rateLimit } from "@/lib/charting/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/chart/quotes?symbols=NABIL,ADBL
 *
 * Last saved session for each symbol: close, previous close, change and date.
 * Bars come from the chart database only. A symbol with no bars is reported as
 * `no_data` with its own reason instead of a made-up price.
 */
export async function GET(req: Request) {
  const limited = rateLimit("chart-quotes", clientKey(req), 120, 60_000);
  if (!limited.ok) {
    return Response.json({ error: "Too many requests" }, { status: 429 });
  }

  const raw = new URL(req.url).searchParams.get("symbols") ?? "";
  const symbols = raw
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean)
    .slice(0, 100);

  if (symbols.length === 0) {
    return Response.json({ error: "symbols is required" }, { status: 400 });
  }

  const now = Math.floor(Date.now() / 1000);
  const quotes = await Promise.all(
    symbols.map(async (input) => {
      const info = await findSymbol(input);
      if (!info) return { symbol: input, status: "unknown_symbol" as const };

      const bars = await getDailyBars(info.symbol, 0, now, 2);
      if (bars.length === 0) return { symbol: info.symbol, status: "no_data" as const };

      const last = bars[bars.length - 1];
      const prev = bars.length > 1 ? bars[bars.length - 2] : null;
      const close = last.close;
      const prevClose = prev?.close ?? null;
      const change = close != null && prevClose != null ? close - prevClose : null;

      return {
        symbol: info.symbol,
        name: info.name,
        status: "ok" as const,
        date: last.tradeDate,
        close,
        prevClose,
        change,
        changePct: change != null && prevClose ? (change / prevClose) * 100 : null,
        open: last.open,
        high: last.high,
        low: last.low,
        volume: last.volume,
        data_status: "endofday" as const,
      };
    }),
  );

  return Response.json({
    generatedAt: new Date().toISOString(),
    timezone: "Asia/Kathmandu",
    quotes,
  });
}
