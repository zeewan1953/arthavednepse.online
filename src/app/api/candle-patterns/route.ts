import { queryRows, listStockSymbols } from "@/lib/charting/store";
import { buildCandlePatternRows, type LastBars } from "@/lib/candle-patterns-scan";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/candle-patterns
 *
 * ShareHub-style candlestick pattern screener from stored daily bars only.
 * For each listed stock, the last stored session (with the previous one
 * for pattern context) is run through the existing `candlePattern`
 * detector. Symbols without a complete stored last bar are skipped.
 * Cached 5 minutes; no upstream fetch on the request path.
 */

let cache: { at: number; payload: unknown } | null = null;
const CACHE_MS = 5 * 60 * 1000;

export async function GET() {
  if (cache && Date.now() - cache.at < CACHE_MS) {
    return Response.json(cache.payload, { headers: { "Cache-Control": "public, max-age=300, s-maxage=300" } });
  }
  try {
    const symbols = await listStockSymbols();
    const meta = new Map(symbols.map((s) => [s.symbol, s] as const));
    const symList = symbols.map((s) => s.symbol);

    // Latest stored date (fast indexed MAX), then only the last 10 calendar
    // days of rows — pattern context needs just the previous stored bar,
    // and a full-table scan over every symbol is needlessly heavy.
    const maxRows = await queryRows("SELECT MAX(trade_date) AS d FROM ohlcv_daily", []).catch(() => [] as any[]);
    const maxDate = String((maxRows as any[])?.[0]?.d ?? "");
    const fromDate = maxDate
      ? new Date(Date.parse(maxDate + "T00:00:00Z") - 10 * 86400000).toISOString().slice(0, 10)
      : "";
    const rows = symList.length && maxDate
      ? await queryRows(
          `SELECT symbol, trade_date, open, high, low, close FROM ohlcv_daily
            WHERE trade_date >= ? AND trade_date <= ? ORDER BY symbol, trade_date DESC`,
          [fromDate, maxDate],
        ).catch(() => [] as any[])
      : [];

    const bySymbol = new Map<string, LastBars["bars"]>();
    for (const r of rows as any[]) {
      const sym = String(r.symbol ?? "");
      if (!meta.has(sym)) continue;
      const arr = bySymbol.get(sym) ?? [];
      if (arr.length >= 2) continue;
      arr.push({
        tradeDate: String(r.trade_date ?? ""),
        open: r.open == null ? null : Number(r.open),
        high: r.high == null ? null : Number(r.high),
        low: r.low == null ? null : Number(r.low),
        close: r.close == null ? null : Number(r.close),
      });
      bySymbol.set(sym, arr);
    }

    const inputs: LastBars[] = [...bySymbol.entries()].map(([symbol, desc]) => ({
      symbol,
      name: meta.get(symbol)?.name ?? null,
      sector: meta.get(symbol)?.sector ?? null,
      bars: [...desc].reverse(),
    }));

    const data = buildCandlePatternRows(inputs);
    const asOf = data[0]?.date ?? null;
    const payload = {
      s: data.length ? "ok" : "pending",
      asOf,
      scanned: inputs.length,
      total: data.length,
      patterns: [
        "Doji",
        "Hammer",
        "Hanging Man",
        "Shooting Star",
        "Inverted Hammer",
        "Bullish Engulfing",
        "Bearish Engulfing",
        "Marubozu",
      ],
      data,
      message: data.length
        ? undefined
        : "No candlestick patterns found on the last stored session. New bars save after each session.",
    };
    cache = { at: Date.now(), payload };
    return Response.json(payload, { headers: { "Cache-Control": "public, max-age=300, s-maxage=300" } });
  } catch (e) {
    return Response.json(
      { s: "error", error: (e as Error)?.message ?? "Failed to load candlestick patterns" },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}
