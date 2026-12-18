import { clientKey, rateLimit } from "@/lib/charting/rate-limit";

import { buildHistory, cachedJson, normalizeResolution, isIntraday } from "@/lib/charting/udf";

import { getDataVersion } from "@/lib/charting/store";

import { requestData } from "@/lib/agent/intel/gateway";

import { nptDayKey, isNepseSessionMinute } from "@/lib/charting/intraday-calendar";

export const runtime = "nodejs";

export const dynamic = "force-dynamic";

// Small-frame (intraday) response cache: same (symbol,res) within TTL returns instantly.
const SMALL_CACHE = new Map<string, { data: unknown; ts: number }>();
const SMALL_TTL = 2_000;

/**

 * GET /api/chart/udf/history?symbol=NABIL&resolution=1D&from=&to=&countback=

 *

 * Returns real daily bars from the chart database. Weekly and monthly bars are

 * built from the same daily rows. When the requested window has no bars the

 * answer is `no_data`, never an empty fabricated candle.

 */

export async function GET(req: Request) {

  const limited = rateLimit("udf-history", clientKey(req), 6000, 60_000);

  if (!limited.ok) {

    return Response.json(

      { s: "error", errmsg: "Too many requests" },

      { status: 429, headers: { "retry-after": String(limited.retryAfter) } },

    );

  }

  const url = new URL(req.url);

  const symbol = (url.searchParams.get("symbol") ?? "").trim();

  const resolutionRaw = url.searchParams.get("resolution") ?? "1D";

  const from = parseInt(url.searchParams.get("from") ?? "0", 10) || 0;

  const to = parseInt(url.searchParams.get("to") ?? "0", 10) || Math.floor(Date.now() / 1000) + 86400;

  const countback = parseInt(url.searchParams.get("countback") ?? "0", 10) || undefined;

  const adjustRaw = (url.searchParams.get("adjust") ?? "unadj").toLowerCase();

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

    /* Atharv first for the six small frames (1,3,5,15,30,60). The gateway
       reads verified stored minutes, aggregates them on session-anchored
       NPT buckets, and returns honest freshness and missing volume.
       Unknown volume stays null here and becomes no_volume below: the
       chart never sees a zero-volume candle. When Atharv has no usable
       bars (index symbols, a symbol with no stored minutes, a store
       error), the legacy live path still runs unchanged: it merges the
       NEPSE security graph with stored minutes and persists graph ticks
       as real 1m candles. Nothing was removed; this is a read-order
       switch through the gateway, with full rollback to the old path. */

    const resNorm = normalizeResolution(resolutionRaw);

    const smallMinutes =
      resNorm === "1" || resNorm === "3" || resNorm === "5" ||
      resNorm === "15" || resNorm === "30" || resNorm === "60"
        ? Number(resNorm)
        : 0;

    if (smallMinutes > 0) {

      const smallKey = `small:${symbol.toUpperCase()}:${smallMinutes}:${countback ?? 1500}`;
      const sh = SMALL_CACHE.get(smallKey);
      if (sh && Date.now() - sh.ts < SMALL_TTL) {
        return Response.json(sh.data, { headers: { "x-atharv": "gateway-cache" } });
      }

      try {

        const gw = await requestData({

          dataset: "intraday",

          symbol: symbol.toUpperCase(),

          timeframeMinutes: smallMinutes,

          countback: countback && countback > 0 ? countback : 1500,

          to: nptDayKey(Math.floor(Date.now() / 1000)),

        });

        const bars = (gw.data as { bars?: Array<{ t: number; o: number; h: number; l: number; c: number; v: number | null }> } | null)?.bars;

        if (gw.ok && Array.isArray(bars) && bars.length > 0) {

          const clean = bars.filter(

            (b) =>

              [b.o, b.h, b.l, b.c].every((n) => Number.isFinite(n) && n > 0) &&

              b.h >= b.l && b.h >= Math.max(b.o, b.c) && b.l <= Math.min(b.o, b.c) &&

              isNepseSessionMinute(b.t),

          );

          if (clean.length > 0) {

            const hasVolume = clean.every((b) => b.v != null && b.v > 0);

            const payload = {

              s: "ok",

              t: clean.map((b) => b.t),

              o: clean.map((b) => b.o),

              h: clean.map((b) => b.h),

              l: clean.map((b) => b.l),

              c: clean.map((b) => b.c),

              ...(hasVolume ? { v: clean.map((b) => b.v as number) } : { no_volume: true }),

            };
            SMALL_CACHE.set(smallKey, { data: payload, ts: Date.now() });

            return Response.json(

              payload,

              { headers: { "x-atharv": "gateway" } },

            );

          }

        }

      } catch { /* fall through to the legacy live path */ }

    }

    const version = await getDataVersion();

    const key = `hist:${symbol.toUpperCase()}:${resolutionRaw}:${from}:${to}:${countback ?? 0}:${adjust}:${version}`;

    const ttlMs = normalizeResolution(resolutionRaw) && !isIntraday(normalizeResolution(resolutionRaw)!) ? 60_000 : 5_000;
    const payload = await cachedJson(key, ttlMs, () => buildHistory(symbol, resolutionRaw, from, to, countback, adjust));

    const status = payload.s === "error" ? 400 : 200;

    return Response.json(payload, { status });

  } catch (e) {

    return Response.json({ s: "error", errmsg: (e as Error).message }, { status: 500 });

  }

}
