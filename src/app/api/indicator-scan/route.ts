import { listStockSymbols, queryRows } from "@/lib/charting/store";
import { buildIndicatorScan, type ScanInput } from "@/lib/indicator-scan";
import type { Bar } from "@/lib/charting/indicators";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/indicator-scan
 *
 * Runs the 50 daily-candle indicators over every listed stock that has stored
 * daily OHLCV. Only confirmed stored sessions are used (one bar per trading
 * session). Long-history indicators (SMA 200, Ichimoku 52) get up to ~2 years
 * of stored bars; a symbol without enough history is counted as insufficient
 * and never receives an invented value. Cached 5 minutes; no upstream fetch.
 */

let cache: { at: number; payload: unknown } | null = null;
const CACHE_MS = 5 * 60 * 1000;
const HISTORY_DAYS = 730;

export async function GET() {
  if (cache && Date.now() - cache.at < CACHE_MS) {
    return Response.json(cache.payload, { headers: { "Cache-Control": "public, max-age=300, s-maxage=300" } });
  }
  try {
    const symbols = await listStockSymbols();
    const meta = new Map(symbols.map((s) => [s.symbol, s] as const));
    const symList = symbols.map((s) => s.symbol);

    const maxRows = await queryRows("SELECT MAX(trade_date) AS d FROM ohlcv_daily", []).catch(() => [] as any[]);
    const maxDate = String((maxRows as any[])?.[0]?.d ?? "");
    const fromDate = maxDate
      ? new Date(Date.parse(maxDate + "T00:00:00Z") - HISTORY_DAYS * 86400000).toISOString().slice(0, 10)
      : "";

    const rows = symList.length && maxDate
      ? await queryRows(
          `SELECT symbol, trade_date, open, high, low, close, volume FROM ohlcv_daily
            WHERE trade_date >= ? AND trade_date <= ? ORDER BY symbol, trade_date`,
          [fromDate, maxDate],
        ).catch(() => [] as any[])
      : [];

    const bySymbol = new Map<string, Bar[]>();
    for (const r of rows as any[]) {
      const sym = String(r.symbol ?? "");
      if (!meta.has(sym)) continue;
      const o = Number(r.open);
      const h = Number(r.high);
      const l = Number(r.low);
      const c = Number(r.close);
      if (![o, h, l, c].every(Number.isFinite)) continue;
      const t = Date.parse(String(r.trade_date ?? "") + "T00:00:00Z") / 1000;
      if (!Number.isFinite(t)) continue;
      const arr = bySymbol.get(sym) ?? [];
      arr.push({ t, o, h, l, c, v: Number(r.volume) || 0 });
      bySymbol.set(sym, arr);
    }

    const inputs: ScanInput[] = [...bySymbol.entries()].map(([symbol, bars]) => ({
      symbol,
      name: meta.get(symbol)?.name ?? null,
      bars,
    }));

    const scan = buildIndicatorScan(inputs);
    const payload = {
      ...scan,
      message: scan.indicators.length
        ? undefined
        : "No stored daily candles yet. Bars save after each trading session.",
    };
    cache = { at: Date.now(), payload };
    return Response.json(payload, { headers: { "Cache-Control": "public, max-age=300, s-maxage=300" } });
  } catch (e) {
    return Response.json(
      { s: "error", error: (e as Error)?.message ?? "Failed to scan indicators" },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}
