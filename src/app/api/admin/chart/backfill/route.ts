import { isChartAdmin } from "@/lib/charting/admin";
import { clientKey, rateLimit } from "@/lib/charting/rate-limit";
import { listChartSymbols, listSymbolsMissingBars, getProviderId, upsertDailyBars, logQuality, type DailyBarRow, type QualityRow, chartDbTarget } from "@/lib/charting/store";
import { isNepseTradingDay } from "@/lib/charting/calendar";
import { validateDailyBar } from "@/lib/charting/validate";
import { getPriceHistoryById, resolveSecurityId, safeNepseCall } from "@/lib/nepse";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

type HistoryItem = {
  businessDate: string;
  openPrice: number;
  highPrice: number;
  lowPrice: number;
  closePrice: number;
  totalTradedQuantity: number;
  totalTradedValue: number;
  previousDayClosePrice: number;
  totalTrades: number;
};

/**
 * POST /api/admin/chart/backfill?limit=20&kind=stock
 *
 * Reads each symbol's real daily history from the NEPSE source, validates it
 * and writes it to the chart database. Bars that fail a hard rule are logged
 * to data_quality and not written.
 */
export async function POST(req: Request) {
  if (!isChartAdmin(req)) return Response.json({ error: "Not allowed" }, { status: 403 });

  const limited = rateLimit("admin-backfill", clientKey(req), 2, 60_000);
  if (!limited.ok) {
    return Response.json(
      { error: "Too many backfill runs. Wait and retry.", retryAfter: limited.retryAfter },
      { status: 429, headers: { "retry-after": String(limited.retryAfter) } },
    );
  }

  const url = new URL(req.url);
  const limit = Math.min(Math.max(parseInt(url.searchParams.get("limit") ?? "20", 10) || 20, 1), 400);
  const kind = url.searchParams.get("kind") ?? "stock";
  // Explicit list for retrying the symbols that failed last time.
  const only = (url.searchParams.get("symbols") ?? "")
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
  const onlyMissing = url.searchParams.get("only_missing") === "1";

  const startedAt = Date.now();
  const errors: Array<{ symbol: string; error: string }> = [];
  const quality: QualityRow[] = [];
  let written = 0;
  let flagged = 0;
  let quarantined = 0;
  let symbolsDone = 0;

  try {
    const all = onlyMissing && only.length === 0 ? await listSymbolsMissingBars(limit) : await listChartSymbols(2000);
    const targets = all
      .filter((s) => (kind === "all" ? true : s.kind === kind))
      .filter((s) => (only.length > 0 ? only.includes(s.symbol) : true))
      .slice(0, only.length > 0 ? only.length : limit);

    for (const t of targets) {
      try {
        // The id saved during symbol sync is fastest and covers the companies
        // that the symbol keymap misses. The keymap is the fallback.
        const id = (await getProviderId(t.symbol)) ?? (await resolveSecurityId(t.symbol));
        if (!id) {
          errors.push({ symbol: t.symbol, error: "security id not found" });
          continue;
        }
        const history = await safeNepseCall(() => getPriceHistoryById(id, 2000), `History ${t.symbol}`);
        const content = ((history as { content?: HistoryItem[] })?.content ?? []).filter(Boolean);

        const rows: DailyBarRow[] = [];
        for (const c of content) {
          const tradeDate = String(c.businessDate).slice(0, 10);
          const bar = {
            symbol: t.symbol,
            tradeDate,
            open: Number(c.openPrice),
            high: Number(c.highPrice),
            low: Number(c.lowPrice),
            close: Number(c.closePrice),
            prevClose: Number(c.previousDayClosePrice) || null,
            volume: Number.isFinite(Number(c.totalTradedQuantity)) ? Number(c.totalTradedQuantity) : null,
            turnover: Number.isFinite(Number(c.totalTradedValue)) ? Number(c.totalTradedValue) : null,
            trades: Number.isFinite(Number(c.totalTrades)) ? Number(c.totalTrades) : null,
          };
          const result = validateDailyBar(bar, { isTradingDay: isNepseTradingDay(tradeDate) });
          if (result.status === "quarantined") {
            quarantined++;
            quality.push({
              symbol: t.symbol,
              tradeDate,
              checkName: result.issues.map((i) => i.check).join(","),
              severity: "error",
              detail: { issues: result.issues, source: "nepse price history" },
            });
            continue;
          }
          if (result.status === "flagged") {
            flagged++;
            quality.push({
              symbol: t.symbol,
              tradeDate,
              checkName: result.issues.map((i) => i.check).join(","),
              severity: "warn",
              detail: { issues: result.issues },
            });
          }
          rows.push({ ...bar, source: "nepse price history", status: result.status });
        }

        written += await upsertDailyBars(rows);
        symbolsDone++;
      } catch (e) {
        errors.push({ symbol: t.symbol, error: (e as Error).message });
      }
    }

    if (quality.length > 0) await logQuality(quality.slice(0, 500));

    return Response.json({
      ok: errors.length === 0,
      database: chartDbTarget(),
      requested: limit,
      kind,
      symbolsDone,
      barsWritten: written,
      flagged,
      quarantined,
      errors: errors.slice(0, 20),
      seconds: Math.round((Date.now() - startedAt) / 1000),
    });
  } catch (e) {
    return Response.json({ ok: false, error: (e as Error).message }, { status: 500 });
  }
}
