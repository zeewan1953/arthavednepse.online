import { clientKey, rateLimit } from "@/lib/charting/rate-limit";
import { getTopList } from "@/lib/accumulation/service";
import { queryRows, saveSnapshot } from "@/lib/charting/store";
import type { AdPeriodKey } from "@/lib/accumulation/engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PERIODS: AdPeriodKey[] = ["today", "3d", "7d", "15d", "1m"];

/**
 * GET /api/accumulation/top?direction=ACCUMULATION&period=7d&limit=5
 * Qualified Top 5 (or fewer) for one direction and session period.
 * Scores are BACKTEST PENDING until walk-forward validation passes.
 *
 * Cache: computed result is kept in memory and served instantly
 * (stale-while-revalidate). Repeated tab switches/reloads never wait on
 * the scoring loop again; a background refresh updates the cache.
 */

const CACHE_TTL_MS = 10 * 60_000; // verified sessions change at most daily
const PERSIST_TTL_MS = 30 * 60_000; // shared DB cache across cold starts
type Built = { s: "ok" | "pending"; [k: string]: unknown };
const cache = new Map<string, { at: number; data: Built }>();
const inflight = new Map<string, Promise<Built>>();
const SNAPSHOT_SOURCE = "accumulation-top";

// Shared persisted cache (works on serverless cold starts too). Best-effort.
async function readPersisted(key: string): Promise<Built | null> {
  try {
    const rows = await queryRows(
      "SELECT payload, fetched_at FROM source_snapshots WHERE source = ? AND endpoint = ? ORDER BY fetched_at DESC LIMIT 1",
      [SNAPSHOT_SOURCE, key],
    );
    const row = rows[0];
    if (!row) return null;
    const at = Date.parse(String(row.fetched_at ?? ""));
    if (!Number.isFinite(at) || Date.now() - at > PERSIST_TTL_MS) return null;
    const data = JSON.parse(String(row.payload)) as Built;
    return data && (data.s === "ok" || data.s === "pending") ? data : null;
  } catch {
    return null;
  }
}

async function writePersisted(key: string, data: Built): Promise<void> {
  try {
    const rows = Array.isArray((data as any).items) ? (data as any).items.length : 0;
    await saveSnapshot({ source: SNAPSHOT_SOURCE, endpoint: key, payload: data, rows });
  } catch { /* optional */ }
}

async function build(direction: "ACCUMULATION" | "DISTRIBUTION", period: AdPeriodKey, limit: number): Promise<Built> {
  const result = await getTopList({ direction, period, limit });
  return { s: result.ok ? "ok" : "pending", ...result } as Built;
}

function refresh(key: string, direction: "ACCUMULATION" | "DISTRIBUTION", period: AdPeriodKey, limit: number): Promise<Built> {
  const ex = inflight.get(key);
  if (ex) return ex;
  const p = build(direction, period, limit)
    .then((data) => {
      // Never cache an empty/pending error over a valid result.
      const cacheable = data.s === "ok" && Array.isArray((data as any).items) && (data as any).items.length > 0;
      if (cacheable || !cache.has(key)) {
        cache.set(key, { at: Date.now(), data });
        if (cacheable) void writePersisted(key, data);
      }
      return data;
    })
    .finally(() => { inflight.delete(key); });
  inflight.set(key, p);
  return p;
}

export async function GET(req: Request) {
  const limited = rateLimit("accdist-top", clientKey(req), 600, 60_000);
  if (!limited.ok) {
    return Response.json({ s: "error", errmsg: "Too many requests" }, { status: 429 });
  }
  const url = new URL(req.url);
  const direction = url.searchParams.get("direction") === "DISTRIBUTION" ? "DISTRIBUTION" : "ACCUMULATION";
  const periodRaw = (url.searchParams.get("period") ?? "7d").toLowerCase();
  const period: AdPeriodKey = (PERIODS.includes(periodRaw as AdPeriodKey) ? periodRaw : "7d") as AdPeriodKey;
  const limit = Math.min(10, Math.max(1, Number(url.searchParams.get("limit") ?? 5) || 5));
  const key = `${direction}|${period}|${limit}`;

  const hit = cache.get(key);
  if (hit) {
    if (Date.now() - hit.at > CACHE_TTL_MS) {
      void refresh(key, direction, period, limit).catch(() => undefined);
    }
    return Response.json(hit.data, { headers: { "cache-control": "no-store" } });
  }

  // Cold memory: try the shared persisted cache before recomputing.
  const persisted = await readPersisted(key);
  if (persisted) {
    cache.set(key, { at: Date.now(), data: persisted });
    if (persisted.s === "ok") {
      void refresh(key, direction, period, limit).catch(() => undefined);
    }
    return Response.json(persisted, { headers: { "cache-control": "no-store" } });
  }

  try {
    const data = await refresh(key, direction, period, limit);
    return Response.json(data, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return Response.json(
      { s: "error", errmsg: (e as Error)?.message ?? "Failed to load accumulation list" },
      { status: 500 },
    );
  }
}
