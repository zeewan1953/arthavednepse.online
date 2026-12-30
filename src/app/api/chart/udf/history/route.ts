import { clientKey, rateLimit } from "@/lib/charting/rate-limit";
import { buildHistory, cachedJson, normalizeResolution, isIntraday } from "@/lib/charting/udf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const limited = rateLimit("udf-history", clientKey(req), 6000, 60_000);
  if (!limited.ok) return Response.json({ s: "error", errmsg: "Too many requests" }, { status: 429, headers: { "retry-after": String(limited.retryAfter) } });
  const p = new URL(req.url).searchParams;
  const symbol = (p.get("symbol") ?? "").trim();
  const resolution = normalizeResolution(p.get("resolution") ?? "1D");
  const from = parseInt(p.get("from") ?? "0", 10) || 0;
  const to = parseInt(p.get("to") ?? "0", 10) || Math.floor(Date.now() / 1000) + 86400;
  const requested = parseInt(p.get("countback") ?? "0", 10);
  const countback = requested > 0 ? Math.min(requested, 10000) : undefined;
  const adjust = p.get("adjust") === "adj" ? "adj" : "unadj";
  if (!symbol || !resolution) return Response.json({ s: "error", errmsg: "Symbol and supported resolution are required." }, { status: 400 });
  try {
    // No data-version round trip: the in-memory cache (cachedJson) plus the
    // short TTL handle freshness, which keeps the endpoint to one DB read.
    // v4: chart-db/NEPSE official bars take precedence over stale archive
    // rows. Bump this key whenever the chart history merge changes so an
    // already-running browser cannot retain pre-fix candles.
    const key = `hist:v8:${symbol.toUpperCase()}:${resolution}:${from}:${to}:${countback ?? 0}:${adjust}`;
    const payload = await cachedJson(key, isIntraday(resolution) ? 3_000 : 10_000,
      () => buildHistory(symbol, resolution, from, to, countback, adjust));
    // Backward-compatible metadata: old clients read s/t/o/h/l/c/v and ignore
    // these fields. New clients can show range, count and freshness.
    const t = Array.isArray(payload.t) ? payload.t : [];
    const enriched = {
      ...payload,
      symbol: symbol.toUpperCase(),
      resolution,
      from,
      to,
      count: t.length,
      firstDate: t.length ? t[0] : null,
      lastDate: t.length ? t[t.length - 1] : null,
      lastVerified: new Date().toISOString(),
      complete: payload.s === "ok",
    };
    // Chart history must never be served stale after a backfill or source
    // correction. The in-memory cache (keyed by symbol/resolution/range) is
    // the only cache and it has a short TTL.
    const cacheControl = "no-store";
    return Response.json(enriched, {
      status: payload.s === "error" ? 400 : 200,
      headers: { "Cache-Control": payload.s === "error" ? "no-store" : cacheControl },
    });
  } catch {
    return Response.json({ s: "error", errmsg: "Chart data is temporarily unavailable." }, { status: 503 });
  }
}