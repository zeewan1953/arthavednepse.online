import { clientKey, rateLimit } from "@/lib/charting/rate-limit";
import { buildHistory, normalizeResolution, cachedJson } from "@/lib/charting/udf";
import { getDataVersion } from "@/lib/charting/store";
import { earlyBuySellSignals } from "@/lib/charting/early-signals";
import type { Bar } from "@/lib/charting/indicators";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/chart/smart-signals?symbol=NABIL&resolution=1D&countback=4000
 *
 * Server-side calculation for the existing Smart Signals indicator.
 * Bars come from the same buildHistory path the chart history route
 * uses. Only BUY/SELL markers are returned; no indicator line values
 * (moving averages, zones, volume ratios) leave the server.
 */
export async function GET(req: Request) {
  const limited = rateLimit("smart-signals", clientKey(req), 3000, 60_000);
  if (!limited.ok) {
    return Response.json(
      { s: "error", errmsg: "Too many requests" },
      { status: 429, headers: { "retry-after": String(limited.retryAfter) } },
    );
  }

  const url = new URL(req.url);
  const symbol = (url.searchParams.get("symbol") ?? "").trim();
  const resolutionRaw = url.searchParams.get("resolution") ?? "1D";
  const countback = Math.min(
    Math.max(parseInt(url.searchParams.get("countback") ?? "4000", 10) || 4000, 60),
    10000,
  );
  const adjustRaw = (url.searchParams.get("adjust") ?? "adj").toLowerCase();
  const adjust: "adj" | "unadj" = adjustRaw === "unadj" ? "unadj" : "adj";

  if (!symbol) {
    return Response.json({ s: "error", errmsg: "symbol is required" }, { status: 400 });
  }
  if (!normalizeResolution(resolutionRaw)) {
    return Response.json(
      { s: "error", errmsg: "Resolution must be 1, 2, 3, 5, 10, 15, 30, 45, 60, 1D, 1W or 1M" },
      { status: 400 },
    );
  }

  try {
    const version = await getDataVersion();
    const to = Math.floor(Date.now() / 1000) + 86400;
    const key = `smart-signals:${symbol.toUpperCase()}:${resolutionRaw}:${countback}:${adjust}:${version}`;
    const signals = await cachedJson(key, 30_000, async () => {
      const payload = await buildHistory(symbol, resolutionRaw, 0, to, countback, adjust);
      if (payload.s !== "ok" || !Array.isArray(payload.t) || !Array.isArray(payload.c)) return [];
      const bars: Bar[] = payload.t.map((t, i) => ({
        t: payload.t![i],
        o: payload.o![i],
        h: payload.h![i],
        l: payload.l![i],
        c: payload.c![i],
        v: Array.isArray(payload.v) ? payload.v[i] : -1,
      }));
      return earlyBuySellSignals(bars).map((s) => ({ time: s.time, side: s.side }));
    });
    return Response.json({ s: "ok", signals });
  } catch (e) {
    return Response.json({ s: "error", errmsg: (e as Error).message }, { status: 500 });
  }
}
