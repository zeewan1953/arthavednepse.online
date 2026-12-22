import { computeRelativeStrength } from "@/lib/relative-strength";
import { benchmarkStatus, type BenchmarkStatus } from "@/lib/gateway/benchmark";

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
  benchmark: BenchmarkStatus | null;
  data: any[];
  rows: any[];
  source: string;
};

let cache: { at: number; data: Payload } | null = null;
let inflight: Promise<Payload> | null = null;

function ttlMs(): number {
  // Five minutes: a screen reload uses the cache, but the ranking follows the
  // market instead of staying an hour old. The refresh runs in the background
  // (stale-while-revalidate), so a caller never waits for it.
  return 5 * 60_000;
}

async function build(): Promise<Payload> {
  const r = await computeRelativeStrength();
  // Read-only: which benchmark spelling the ranking actually read, and which
  // aliases lag behind. Additive field; existing clients ignore it.
  const benchmark = await benchmarkStatus(r.indexAsOf ?? null).catch(() => null);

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
    benchmark,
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
