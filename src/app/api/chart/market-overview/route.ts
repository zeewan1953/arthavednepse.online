import { queryRows, findSymbol } from "@/lib/charting/store";
import { isNepseTradingDay } from "@/lib/charting/calendar";
import { validateDailyBar } from "@/lib/charting/validate";
import { clientKey, rateLimit } from "@/lib/charting/rate-limit";
import { getMarketSession, getNPTNow } from "@/lib/market-hours";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/chart/market-overview?symbol=NABIL
 *
 * Market overview + data-status summary for the chart dashboard.
 * Every value comes from the stored daily bars only. Nothing is estimated:
 * fields with no real source are null and the UI shows "-".
 *
 *  - index: last stored NEPSE INDEX close, its previous close, change, pct
 *  - symbol: last stored bar for the symbol (same rule)
 *  - totals: sum of volume/turnover over the latest stored trading day
 *    (stock rows only; index rows are skipped, they repeat the whole market)
 *  - dataStatus: valid/invalid/duplicate counts for the requested symbol
 *  - marketStatus: open/pre-open/closed from the NPT calendar clock
 *  - dataKind: "live" only in session, else "endofday" (last stored session)
 */
export async function GET(req: Request) {
  const limited = rateLimit("chart-market-overview", clientKey(req), 120, 60_000);
  if (!limited.ok) return Response.json({ error: "Too many requests" }, { status: 429 });

  const raw = (new URL(req.url).searchParams.get("symbol") ?? "").trim().toUpperCase();
  // Default symbol: NEPSE INDEX when none is given (chart opens on NEPSE).
  const symbol = raw || "NEPSE INDEX";

  const info = await findSymbol(symbol).catch(() => null);
  const canonical = info?.symbol ?? symbol;

  // Latest stored trading date across all stock rows.
  const dateRows = (await queryRows(
    `SELECT MAX(trade_date) AS d FROM ohlcv_daily`,
  ).catch(() => [])) as any[];
  // ohlcv_daily has no kind column; latest date overall is fine, index rows
  // share the same trading calendar.
  const latestDate: string | null =
    dateRows[0]?.d ?? null;

  const lastDate = latestDate;

  // --- totals for the latest stored day (stocks only) ---
  let totalVolume: number | null = null;
  let totalTurnover: number | null = null;
  let turnoverSymbols = 0;
  if (lastDate) {
    const tRows = (await queryRows(
      `SELECT COUNT(*) AS n,
              COUNT(turnover) AS with_turnover,
              COALESCE(SUM(volume), 0) AS vol,
              COALESCE(SUM(turnover), 0) AS turn
       FROM ohlcv_daily
       WHERE trade_date = ? AND symbol NOT LIKE '%INDEX%'`,
      [lastDate],
    ).catch(() => [])) as any[];
    const r = tRows[0];
    if (r && Number(r.n) > 0) {
      totalVolume = Number(r.vol) || null;
      turnoverSymbols = Number(r.with_turnover) || 0;
      totalTurnover = turnoverSymbols > 0 ? Number(r.turn) || null : null;
    }
  }

  const barFor = async (sym: string) => {
    const rows = (await queryRows(
      `SELECT trade_date, open, high, low, close, prev_close, volume, turnover, source
       FROM ohlcv_daily WHERE symbol = ? ORDER BY trade_date DESC LIMIT 2`,
      [sym.toUpperCase()],
    ).catch(() => [])) as any[];
    if (!rows.length) return null;
    const last = rows[0];
    const prev = rows.length > 1 ? rows[1] : null;
    const close = last.close == null ? null : Number(last.close);
    const prevClose = prev?.close == null ? null : Number(prev.close);
    const change = close != null && prevClose != null ? close - prevClose : null;
    return {
      symbol: sym.toUpperCase(),
      date: String(last.trade_date),
      close,
      prevClose,
      change,
      changePct: change != null && prevClose ? (change / prevClose) * 100 : null,
      open: last.open == null ? null : Number(last.open),
      high: last.high == null ? null : Number(last.high),
      low: last.low == null ? null : Number(last.low),
      volume: last.volume == null ? null : Number(last.volume),
      turnover: last.turnover == null ? null : Number(last.turnover),
      source: last.source ? String(last.source) : null,
    };
  };

  const [indexBar, symbolBar] = await Promise.all([
    barFor("NEPSE INDEX").catch(() => null),
    barFor(canonical).catch(() => null),
  ]);

  // --- data-status counts for the requested symbol ---
  let valid = 0, invalid = 0, duplicatesRemoved = 0;
  try {
    const rows = (await queryRows(
      `SELECT trade_date, open, high, low, close, prev_close, volume, turnover
       FROM ohlcv_daily WHERE symbol = ? ORDER BY trade_date ASC LIMIT 20000`,
      [canonical.toUpperCase()],
    ).catch(() => [])) as any[];
    const seen = new Set<string>();
    for (const r of rows) {
      const date = String(r.trade_date);
      if (seen.has(date)) { duplicatesRemoved++; continue; }
      seen.add(date);
      const res = validateDailyBar(
        {
          symbol: canonical.toUpperCase(),
          trades: null,
          tradeDate: date,
          open: r.open == null ? null : Number(r.open),
          high: r.high == null ? null : Number(r.high),
          low: r.low == null ? null : Number(r.low),
          close: r.close == null ? null : Number(r.close),
          prevClose: r.prev_close == null ? null : Number(r.prev_close),
          volume: r.volume == null ? null : Number(r.volume),
          turnover: r.turnover == null ? null : Number(r.turnover),
        },
        { isTradingDay: isNepseTradingDay(date), skipTurnoverCheck: true },
      );
      if (res.status === "quarantined") invalid++;
      else valid++;
    }
  } catch { /* counts stay 0; UI shows what it has */ }

  const session = getMarketSession(getNPTNow());
  const marketStatus = session === "open" ? "open" : session === "pre-open" ? "pre-open" : "closed";

  return Response.json({
    timezone: "Asia/Kathmandu",
    generatedAt: new Date().toISOString(),
    marketStatus,
    dataKind: marketStatus === "open" ? "live" : "endofday",
    symbol: canonical,
    latestDate: lastDate,
    index: indexBar
      ? { close: indexBar.close, prevClose: indexBar.prevClose, change: indexBar.change, changePct: indexBar.changePct, date: indexBar.date }
      : null,
    symbolBar,
    totalVolume,
    totalTurnover,
    turnoverSymbols,
    dataStatus: {
      source: symbolBar?.source ?? "NEPSE stored daily bars",
      valid,
      invalid,
      duplicatesRemoved,
    },
  });
}
