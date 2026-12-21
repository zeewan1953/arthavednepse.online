import "server-only";

import { isNepseTradingDay } from "@/lib/charting/calendar";

let lastRunDate: string | null = null;

function nptDateHour(): { date: string; hour: number; minute: number } {
  const now = new Date();
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kathmandu",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hour12: false,
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    hour: Number(get("hour")),
    minute: Number(get("minute")),
  };
}

export type EodPersistResult = {
  ok: boolean;
  skipped: boolean;
  reason?: string;
  date: string;
  result?: { symbols: number; candles: number; indexSymbols: number; indexCandles: number; errors: number };
};

/**
 * End-of-day job: persist today's 1-minute bars to intraday_candles.
 * Idempotent (upsert). Runs only on a trading day, after market close (>=15:00 NPT).
 * Safe to call many times; a second call the same day is a no-op.
 */
export async function persistEodIntraday(force = false): Promise<EodPersistResult> {
  const { date, hour, minute } = nptDateHour();
  if (!force && !isNepseTradingDay(date)) {
    return { ok: true, skipped: true, reason: "not a trading day", date };
  }
  if (!force && (hour < 15)) {
    return { ok: true, skipped: true, reason: "market not closed yet", date };
  }
  if (!force && lastRunDate === date) {
    return { ok: true, skipped: true, reason: "already ran today", date };
  }
  try {
    const { accumulateTodayIntraday } = await import("@/lib/charting/intraday-accumulate");
    const acc = await accumulateTodayIntraday();
    lastRunDate = date;
    return {
      ok: true, skipped: false, date,
      result: { symbols: acc.symbols, candles: acc.candles, indexSymbols: acc.indexSymbols, indexCandles: acc.indexCandles, errors: acc.errors },
    };
  } catch (e) {
    return { ok: false, skipped: false, reason: String(e).slice(0, 200), date };
  }
}
