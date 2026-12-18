import { queryRows } from "@/lib/charting/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

let cache: { at: number; data: any[] } | null = null;
const CACHE_MS = 10 * 60 * 1000;

function num(v: unknown): number {
  if (v == null) return 0;
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

export async function GET() {
  if (cache && Date.now() - cache.at < CACHE_MS) {
    return Response.json({ rows: cache.data, cached: true });
  }
  try {
    const rows = (await queryRows(`
      WITH ranked AS (
        SELECT o.symbol, o.close, o.trade_date,
          ROW_NUMBER() OVER (PARTITION BY o.symbol ORDER BY o.trade_date DESC) AS rn
        FROM ohlcv_daily o
        JOIN symbols s ON s.symbol = o.symbol
        WHERE s.kind = 'stock' AND (s.listed = 1 OR s.listed = TRUE)
      )
      SELECT s.symbol, s.name, s.sector,
        r1.close AS last_close, r2.close AS prev_close
      FROM symbols s
      LEFT JOIN ranked r1 ON r1.symbol = s.symbol AND r1.rn = 1
      LEFT JOIN ranked r2 ON r2.symbol = s.symbol AND r2.rn = 2
      WHERE s.kind = 'stock' AND (s.listed = 1 OR s.listed = TRUE)
      ORDER BY s.symbol
    `)) as any[];

    const out: any[] = [];
    for (const r of rows) {
      const lastClose = num(r.last_close ?? r.lastClose);
      const prevClose = num(r.prev_close ?? r.prevClose);
      if (lastClose <= 0 || prevClose <= 0) continue;
      const changePct = ((lastClose - prevClose) / prevClose) * 100;
      out.push({
        symbol: String(r.symbol),
        name: String(r.name ?? r.symbol),
        sector: r.sector == null ? null : String(r.sector),
        close: Number(lastClose.toFixed(2)),
        changePct: Number(changePct.toFixed(2)),
      });
    }
    cache = { at: Date.now(), data: out };
    return Response.json({ rows: out, cached: false });
  } catch (e) {
    if (cache) return Response.json({ rows: cache.data, cached: true, stale: true });
    return Response.json({ rows: [], cached: false, error: String(e) }, { status: 200 });
  }
}
