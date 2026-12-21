import "server-only";

/**
 * Small in-memory rate limiter.
 *
 * One process, one window per (bucket, key). Enough to stop a single client
 * from hammering the chart API. A shared store (Redis) can replace this later
 * without changing the call sites.
 */

type Entry = { count: number; resetAt: number };
const buckets = new Map<string, Entry>();

export function clientKey(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return req.headers.get("x-real-ip") ?? "local";
}

export function rateLimit(
  bucket: string,
  key: string,
  limit: number,
  windowMs: number,
): { ok: boolean; remaining: number; retryAfter: number } {
  const now = Date.now();
  const id = `${bucket}:${key}`;
  const entry = buckets.get(id);
  if (!entry || entry.resetAt <= now) {
    buckets.set(id, { count: 1, resetAt: now + windowMs });
    return { ok: true, remaining: limit - 1, retryAfter: 0 };
  }
  entry.count += 1;
  if (entry.count > limit) {
    return { ok: false, remaining: 0, retryAfter: Math.ceil((entry.resetAt - now) / 1000) };
  }
  return { ok: true, remaining: limit - entry.count, retryAfter: 0 };
}

/** Housekeeping: drop expired windows so the map cannot grow forever. */
export function sweepRateLimits(): void {
  const now = Date.now();
  for (const [k, v] of buckets) if (v.resetAt <= now) buckets.delete(k);
}
