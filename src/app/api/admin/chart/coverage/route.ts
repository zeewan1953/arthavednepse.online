import { isChartAdmin } from "@/lib/charting/admin";
import { queryRows } from "@/lib/charting/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Row = {
  symbol: string;
  name: string;
  kind: string;
  bars: number;
  firstDate: string | null;
  lastDate: string | null;
};

/**
 * GET /api/admin/chart/coverage
 *
 * Read-only coverage report for every chart symbol. Uses the existing
 * symbols + ohlcv_daily tables; it does not write or change data.
 */
export async function GET(req: Request) {
  if (!isChartAdmin(req)) return Response.json({ error: "Not allowed" }, { status: 403 });
  try {
    const rows = (await queryRows(
      `SELECT s.symbol, s.name, s.kind,
              COUNT(o.trade_date) AS bars,
              MIN(o.trade_date) AS firstDate,
              MAX(o.trade_date) AS lastDate
       FROM symbols s
       LEFT JOIN ohlcv_daily o ON o.symbol = s.symbol
       GROUP BY s.symbol, s.name, s.kind
       ORDER BY s.kind, s.symbol`,
    )) as Array<Record<string, unknown>>;

    const list: Row[] = rows.map((r) => ({
      symbol: String(r.symbol),
      name: String(r.name ?? ""),
      kind: String(r.kind ?? ""),
      bars: Number(r.bars ?? 0),
      firstDate: r.firstDate ? String(r.firstDate) : null,
      lastDate: r.lastDate ? String(r.lastDate) : null,
    }));

    const latest = list.reduce<string | null>((m, r) => (r.lastDate && (!m || r.lastDate > m) ? r.lastDate : m), null);

    const summary = {
      total: list.length,
      complete: list.filter((r) => r.bars >= 1000 && r.lastDate === latest).length,
      partial: list.filter((r) => r.bars > 0 && r.bars < 1000).length,
      unavailable: list.filter((r) => r.bars === 0).length,
      stale: list.filter((r) => r.bars > 0 && r.lastDate !== latest).length,
      byKind: Object.fromEntries(
        [...new Set(list.map((r) => r.kind))].map((kind) => {
          const group = list.filter((r) => r.kind === kind);
          return [
            kind,
            {
              total: group.length,
              withBars: group.filter((r) => r.bars > 0).length,
              noBars: group.filter((r) => r.bars === 0).length,
            },
          ];
        }),
      ),
    };

    return Response.json({ ok: true, latestStoredDate: latest, summary, rows: list });
  } catch (e) {
    return Response.json({ ok: false, error: (e as Error).message }, { status: 500 });
  }
}
