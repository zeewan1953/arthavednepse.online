import { computeRelativeStrength } from "@/lib/relative-strength";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Relative Strength API — one SQL window query for all symbols (no N+1).
 * Response shape serves both /relative-strength (rich `data`) and
 * /data-name (`rows` + `leaders`), and keeps the old fields for safety.
 *
 * Cache: value is served instantly (stale-while-revalidate) and refreshed
 * in the background. TTL is longer when the market is closed; a failed
 * refresh keeps the last valid payload.
 */

type Payload = {
  success: boolean;
  asOf: string | null;
  indexAsOf: string | null;
  indexClose: number | null;
  indexDate: string | null;
  universe: number;
  count: number;
  leaders: number;
  windowCounts: Record<string, number>;
  notes: string[];
  data: any[];
  rows: any[];
  source: string;
};

let cache: { at: number; data: Payload } | null = null;
let inflight: Promise<Payload> | null = null;

function ttlMs(): number {
  // Recompute at most once per hour; frequent reloads use the cache.
  return 60 * 60_000;
}

async function build(): Promise<Payload> {
  const r = await computeRelativeStrength();
  const leaders = r.rows.filter((x) => x.rsScore >= 90).length;
  const data = r.rows;
  const rows = r.rows.map((x) => ({
    symbol: x.symbol,
    name: x.company_name,
    sector: x.sector,
    rsScore: x.rsScore,
    beat3: x.beat3m,
    beat6: x.beat6m,
    close: x.close,
    dayPct: x.dayPct,
    high52: x.high52,
    low52: x.low52,
  }));
  return {
    success: true,
    asOf: r.asOf,
    indexAsOf: r.indexAsOf,
    indexClose: r.indexClose,
    indexDate: r.asOf ?? r.indexAsOf,
    universe: r.universe,
    count: data.length,
    leaders,
    windowCounts: r.windowCounts,
    notes: r.notes,
    data,
    rows,
    source: "chart-db",
  };
}

function refresh(): Promise<Payload> {
  if (!inflight) {
    inflight = build()
      .then((p) => {
        cache = { at: Date.now(), data: p };
        return p;
      })
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
}

export async function GET() {
  if (cache) {
    const fresh = Date.now() - cache.at < ttlMs();
    if (!fresh) {
      // Stale-while-revalidate: kick off a background refresh, return old now.
      void refresh().catch(() => undefined);
    }
    return Response.json(cache.data);
  }
  try {
    const p = await refresh();
    return Response.json(p);
  } catch (e) {
    return Response.json(
      { success: false, error: (e as Error)?.message ?? "Failed to compute relative strength" },
      { status: 500 },
    );
  }
}
