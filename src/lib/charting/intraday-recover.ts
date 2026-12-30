import "server-only";

import { getIntradayCandles, saveIntradayCandlesBatch } from "@/lib/db";
import { aggregateRealIntraday, isNepseSessionMinute, type AggBar } from "@/lib/charting/intraday-calendar";
import { looksTruncated } from "@/lib/charting/intraday-integrity";
import { fetchShareHubCompanyTicks, fetchShareHubIndexCandles, shareHubIndexName } from "@/lib/dual-source";

/**
 * Fill a hole in TODAY's intraday candles for one symbol.
 *
 * Why: the 1-minute series is built from the live tick source during the
 * session. If a run fails or is throttled, the rest of the session can stay
 * empty and every 15m/30m/1h candle after the hole is missing.
 *
 * Scope: the live source serves the current session only ("Past days are not
 * served here" in dual-source.ts), so this can repair today, not older days.
 * The end-of-day job covers the same day before it ends.
 *
 * Safety: one attempt per symbol per 5 minutes, session minutes only, upsert on
 * (symbol, ts) — a repeat never duplicates a candle.
 */

const THROTTLE_MS = 5 * 60_000;
const recent = new Map<string, number>();

export type RecoverResult = "recovered" | "current" | "throttled" | "no-data" | "closed";

export async function recoverSymbolIntraday(symbolInput: string): Promise<RecoverResult> {
  const symbol = symbolInput.trim().toUpperCase();
  if (!symbol) return "no-data";
  const nowSec = Math.floor(Date.now() / 1000);
  if (!isNepseSessionMinute(nowSec)) return "closed";

  const last = recent.get(symbol) ?? 0;
  if (Date.now() - last < THROTTLE_MS) return "throttled";
  recent.set(symbol, Date.now());

  try {
    const stored = await getIntradayCandles(symbol, nowSec - 86_400, nowSec, 4000).catch(() => []);
    const lastTs = stored.length ? stored[stored.length - 1].ts : null;
    if (!looksTruncated(lastTs, nowSec)) return "current";

    let rows: AggBar[] = [];
    if (/INDEX/.test(symbol)) {
      const candles = await fetchShareHubIndexCandles(shareHubIndexName(symbol)).catch(() => []);
      rows = candles
        .filter((c) => isNepseSessionMinute(c.ts))
        .map((c) => ({ t: c.ts, o: c.open, h: c.high, l: c.low, c: c.close, v: c.volume }));
    } else {
      const ticks = await fetchShareHubCompanyTicks(symbol).catch(() => []);
      rows = aggregateRealIntraday(
        ticks.map((t) => ({ ts: t.ts, open: t.price, high: t.price, low: t.price, close: t.price, volume: t.qty })),
        1,
      ).filter((b) => isNepseSessionMinute(b.t));
    }
    if (!rows.length) return "no-data";

    const fresh = rows.filter((r) => lastTs == null || r.t > lastTs);
    if (!fresh.length) return "current";
    await saveIntradayCandlesBatch(
      fresh.map((r) => ({ symbol, candle: { ts: r.t, open: r.o, high: r.h, low: r.l, close: r.c, volume: r.v } })),
    );
    return "recovered";
  } catch {
    return "no-data";
  }
}

/** Fire-and-forget version for a chart read: never waits, never throws. */
export function recoverSymbolIntradayInBackground(symbol: string): void {
  void recoverSymbolIntraday(symbol).catch(() => undefined);
}
