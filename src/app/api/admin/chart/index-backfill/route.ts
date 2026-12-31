import { isChartAdmin } from "@/lib/charting/admin";
import { clientKey, rateLimit } from "@/lib/charting/rate-limit";
import { upsertDailyBars, logQuality, chartDbTarget, saveSnapshot, type DailyBarRow, type QualityRow } from "@/lib/charting/store";
import { isNepseTradingDay } from "@/lib/charting/calendar";
import { validateDailyBar } from "@/lib/charting/validate";
import { getNepse, safeNepseCall } from "@/lib/nepse";
import { fetchShareHubRecentDaily } from "@/lib/dual-source";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

type IndexHistoryItem = {
  businessDate: string;
  openIndex: number;
  highIndex: number;
  lowIndex: number;
  closingIndex: number;
  absChange?: number;
  turnoverValue?: number;
  turnoverVolume?: number;
  totalTransaction?: number;
};

/**
 * POST /api/admin/chart/index-backfill?index=58&symbol=NEPSE%20INDEX
 *
 * NEPSE serves index OHLC through /api/nots/index/history/<exchangeIndexId>.
 * The stock history endpoint never returns the index, so this route fills the
 * index gap with real bars only. Nothing is invented when the source is empty.
 */
async function handler(req: Request) {
  if (!isChartAdmin(req)) return Response.json({ error: "Not allowed" }, { status: 403 });

  const limited = rateLimit("admin-index-backfill", clientKey(req), 2, 60_000);
  if (!limited.ok) {
    return Response.json(
      { error: "Too many index backfill runs. Wait and retry.", retryAfter: limited.retryAfter },
      { status: 429, headers: { "retry-after": String(limited.retryAfter) } },
    );
  }

  const url = new URL(req.url);
  const exchangeIndexId = parseInt(url.searchParams.get("index") ?? "58", 10) || 58;
  const symbol = (url.searchParams.get("symbol") ?? "NEPSE INDEX").trim().toUpperCase();

  const startedAt = Date.now();
  const quality: QualityRow[] = [];
  let flagged = 0;
  let quarantined = 0;

  try {
    const history = await safeNepseCall(
      () => getNepse().requestGETAPI<{ content?: IndexHistoryItem[]; totalElements?: number }>(
        `/api/nots/index/history/${exchangeIndexId}?size=500&page=0`,
      ),
      `Index history ${exchangeIndexId}`,
    );
    const content = (history?.content ?? []).filter(Boolean);
    if (content.length === 0) {
      return Response.json({ ok: false, error: "The source returned no index rows." }, { status: 502 });
    }

    // Keep the raw rows before any cleaning, so a future source change can be
    // audited or replayed without calling NEPSE again.
    const snapshot = await saveSnapshot({
      source: "nepse",
      endpoint: `/api/nots/index/history/${exchangeIndexId}`,
      payload: history,
      rows: content.length,
    }).catch(() => ({ stored: false }));

    const rows: DailyBarRow[] = [];
    for (const c of content) {
      const tradeDate = String(c.businessDate).slice(0, 10);
      const close = Number(c.closingIndex);
      const absChange = Number(c.absChange);
      const bar = {
        symbol,
        tradeDate,
        open: Number(c.openIndex),
        high: Number(c.highIndex),
        low: Number(c.lowIndex),
        close,
        prevClose: Number.isFinite(absChange) ? Number((close - absChange).toFixed(2)) : null,
        // The chart's index volume is turnover in rupees, consistent with the
        // ShareHub index feed. turnoverVolume is share quantity and is a
        // different unit, which makes older bars disappear beside recent ones.
        volume: Number.isFinite(Number(c.turnoverValue)) && Number(c.turnoverValue) > 0
          ? Number(c.turnoverValue)
          : null,
        turnover: Number.isFinite(Number(c.turnoverValue)) ? Number(c.turnoverValue) : null,
        trades: Number.isFinite(Number(c.totalTransaction)) ? Number(c.totalTransaction) : null,
      };
      const result = validateDailyBar(bar, { isTradingDay: isNepseTradingDay(tradeDate), skipTurnoverCheck: true });
      if (result.status === "quarantined") {
        quarantined++;
        quality.push({
          symbol,
          tradeDate,
          checkName: result.issues.map((i) => i.check).join(","),
          severity: "error",
          detail: { issues: result.issues, source: "nepse index history" },
        });
        continue;
      }
      if (result.status === "flagged") {
        flagged++;
        quality.push({
          symbol,
          tradeDate,
          checkName: result.issues.map((i) => i.check).join(","),
          severity: "warn",
          detail: { issues: result.issues, source: "nepse index history" },
        });
      }
      rows.push({ ...bar, source: "nepse index history", status: result.status });
    }

    const written = await upsertDailyBars(rows);
    let shareHubWritten = 0;
    if (symbol === "NEPSE INDEX") {
      const shareHubRows = await fetchShareHubRecentDaily("NEPSE", 3).catch(() => []);
      shareHubWritten = await upsertDailyBars(shareHubRows
        .filter((r) => r.turnover > 0 && r.close > 0)
        .map((r) => ({
          symbol,
          tradeDate: r.tradeDate,
          open: r.open,
          high: r.high,
          low: r.low,
          close: r.close,
          prevClose: null,
          volume: r.turnover,
          turnover: r.turnover,
          trades: null,
          source: "sharehub index history",
          status: "ok" as const,
        })));
    }
    if (quality.length > 0) await logQuality(quality.slice(0, 500));

    return Response.json({
      ok: true,
      database: chartDbTarget(),
      symbol,
      exchangeIndexId,
      sourceRows: content.length,
      rawSnapshotSaved: snapshot.stored,
      barsWritten: written + shareHubWritten,
      flagged,
      quarantined,
      firstDate: rows[0]?.tradeDate ?? null,
      lastDate: rows[rows.length - 1]?.tradeDate ?? null,
      seconds: Math.round((Date.now() - startedAt) / 1000),
    });
  } catch (e) {
    return Response.json({ ok: false, error: (e as Error).message }, { status: 500 });
  }
}

/* POST for tools and the admin panel, GET so an external cron can call it. */
export const POST = handler;
export const GET = handler;
