import { clientKey, rateLimit } from "@/lib/charting/rate-limit";
import { buildHistory, cachedJson, normalizeResolution, isIntraday } from "@/lib/charting/udf";
import { getDataVersion } from "@/lib/charting/store";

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
    const version = await getDataVersion();
    const key = `hist:v2:${symbol.toUpperCase()}:${resolution}:${from}:${to}:${countback ?? 0}:${adjust}:${version}`;
    const payload = await cachedJson(key, isIntraday(resolution) ? 2_000 : 5_000,
      () => buildHistory(symbol, resolution, from, to, countback, adjust));
    // Historical bars: safe to cache at the edge for a short time; intradays
    // change fast, so they get the shorter window.
    const cacheControl = isIntraday(resolution)
      ? "public, max-age=15, s-maxage=15, stale-while-revalidate=30"
      : "public, max-age=60, s-maxage=300, stale-while-revalidate=600";
    return Response.json(payload, {
      status: payload.s === "error" ? 400 : 200,
      headers: { "Cache-Control": payload.s === "error" ? "no-store" : cacheControl },
    });
  } catch {
    return Response.json({ s: "error", errmsg: "Chart data is temporarily unavailable." }, { status: 503 });
  }
}
