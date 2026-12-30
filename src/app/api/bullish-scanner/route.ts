import { computeBullishScanner } from "@/lib/bullish-scanner";

export const runtime = "nodejs";
export const revalidate = 60;

type Payload = {
  success: boolean;
  asOf: string | null;
  universe: number;
  excludedCount: number;
  count: number;
  notes: string[];
  data: any[];
  stale: boolean;
};

let cache: { at: number; data: Payload } | null = null;
let inflight: Promise<Payload> | null = null;

function ttlMs() { return 60_000; }

async function build(): Promise<Payload> {
  const r = await computeBullishScanner();
  const now = Date.now();
  const asOf = r.asOf;
  let stale = false;
  if (asOf) {
    const diff = (now - Date.parse(asOf + "T00:00:00Z")) / 86400000;
    if (diff > 3) stale = true;
  }
  return {
    success: true,
    asOf,
    universe: r.universe,
    excludedCount: r.excludedCount,
    count: r.rows.length,
    notes: r.notes,
    data: r.rows,
    stale,
  };
}

function refresh(): Promise<Payload> {
  if (!inflight) {
    inflight = build().then((p) => { cache = { at: Date.now(), data: p }; return p; }).finally(() => { inflight = null; });
  }
  return inflight;
}

export async function GET() {
  if (cache) {
    const fresh = Date.now() - cache.at < ttlMs();
    if (!fresh) void refresh().catch(() => undefined);
    return Response.json(cache.data);
  }
  try {
    const p = await refresh();
    return Response.json(p);
  } catch (e) {
    return Response.json({ success: false, error: (e as Error)?.message ?? "Failed" }, { status: 500 });
  }
}
