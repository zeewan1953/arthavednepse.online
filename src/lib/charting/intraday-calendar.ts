// Pure NEPSE intraday calendar + bucketing (no server-only deps, testable).
// Session: 11:00-15:00 NPT on trading days. Trading week: Sun-Thu before
// 6 Apr 2026, Mon-Fri from 6 Apr 2026 (see calendar.ts). Buckets anchor to
// the 11:00 session open, so 15m/30m/60m start at 11:00, 12:00 ... NPT and
// never cross a day. Only real session minutes on trading days ever form a
// candle: minutes list is exactly what exists in the real 1m store; nothing
// is padded, forward-filled or fabricated when older data is absent.
import { isNepseTradingDay } from "@/lib/charting/calendar";

export const NPT_OFFSET_SEC = 5 * 3600 + 45 * 60; // UTC+5:45
export const SESSION_OPEN_MIN = 11 * 60; // 11:00 NPT
export const SESSION_CLOSE_MIN = 15 * 60; // 15:00 NPT
export const PRE_OPEN_MIN = 10 * 60 + 40; // 10:40 NPT — collection starts here

/** NPT calendar date (YYYY-MM-DD) of an epoch-second timestamp. */
export function nptDayKey(tsSec: number): string {
  return new Date((tsSec + NPT_OFFSET_SEC) * 1000).toISOString().slice(0, 10);
}

/** True only for a real NEPSE session minute on a trading day (11:00-15:00
 *  NPT on a trading day per the era-aware calendar; Sundays count before
 *  6 Apr 2026). */
export function isNepseSessionMinute(tsSec: number): boolean {
  const d = new Date((tsSec + NPT_OFFSET_SEC) * 1000);
  const mins = d.getUTCHours() * 60 + d.getUTCMinutes();
  if (mins < SESSION_OPEN_MIN || mins >= SESSION_CLOSE_MIN) return false;
  return isNepseTradingDay(nptDayKey(tsSec));
}

/** True from 10:40 NPT on a trading day until close. Collection and the
 *  pre-open watch start here — data is gathered before the 11:00 open,
 *  but no candle is drawn until the session really opens. */
export function isNepsePreOpenMinute(tsSec: number): boolean {
  const d = new Date((tsSec + NPT_OFFSET_SEC) * 1000);
  const mins = d.getUTCHours() * 60 + d.getUTCMinutes();
  if (mins < PRE_OPEN_MIN || mins >= SESSION_CLOSE_MIN) return false;
  return isNepseTradingDay(nptDayKey(tsSec));
}

/**
 * Gate for TODAY's daily candle. A daily bar for the current session may
 * only exist once the market really opens at 11:00 NPT (or later in the
 * session). Before 11:00 the chart shows the previous completed day —
 * the date alone never creates a candle. Past completed days pass as-is.
 */
export function canFormDailyCandle(tradeDate: string, nowSec: number): boolean {
  if (!isNepseTradingDay(tradeDate)) return false;
  const today = nptDayKey(nowSec);
  if (tradeDate < today) return true;
  if (tradeDate > today) return false;
  const d = new Date((nowSec + NPT_OFFSET_SEC) * 1000);
  const mins = d.getUTCHours() * 60 + d.getUTCMinutes();
  return mins >= SESSION_OPEN_MIN;
}

export type MinuteRow = { ts: number; open: number; high: number; low: number; close: number; volume: number };
export type AggBar = { t: number; o: number; h: number; l: number; c: number; v: number | null };

/** Epoch sec of the session-open bucket start containing `tsSec` (NPT day). */
export function sessionBucketStart(tsSec: number, minutes: number): number {
  const size = minutes * 60;
  const shifted = tsSec + NPT_OFFSET_SEC;
  const dayStart = Math.floor(shifted / 86400) * 86400 - NPT_OFFSET_SEC; // NPT midnight, UTC sec
  const openTs = dayStart + SESSION_OPEN_MIN * 60;
  const rel = tsSec - openTs;
  if (rel < 0) return openTs - size; // before session: pre-open bucket, dropped by caller
  return openTs + Math.floor(rel / size) * size;
}

/**
 * Aggregate REAL minute rows into `minutes` bars. Non-session rows (weekend,
 * holiday, outside 11:00-15:00 NPT) are dropped and never form a candle.
 * A bucket exists only if at least one real minute falls in it — no fill.
 */
export function aggregateRealIntraday(rows: MinuteRow[], minutes: number): AggBar[] {
  const real = rows.filter(
    (r) => Number.isFinite(r.ts) && Number.isFinite(r.close) && r.close > 0 && isNepseSessionMinute(r.ts),
  );
  real.sort((a, b) => a.ts - b.ts);
  if (minutes <= 1) {
    const out: AggBar[] = [];
    for (const r of real) {
      const key = Math.floor(r.ts / 60) * 60;
      const last = out[out.length - 1];
      if (last && last.t === key) {
        last.h = Math.max(last.h, r.high);
        last.l = Math.min(last.l, r.low);
        last.c = r.close;
        last.v = (last.v ?? 0) + (Number.isFinite(r.volume) ? r.volume : 0);
      } else {
        out.push({ t: key, o: r.open, h: r.high, l: r.low, c: r.close, v: Number.isFinite(r.volume) ? r.volume : 0 });
      }
    }
    return out;
  }
  const groups = new Map<number, AggBar>();
  for (const r of real) {
    const key = sessionBucketStart(r.ts, minutes);
    const cur = groups.get(key);
    if (!cur) {
      groups.set(key, { t: key, o: r.open, h: r.high, l: r.low, c: r.close, v: Number.isFinite(r.volume) ? r.volume : 0 });
    } else {
      cur.h = Math.max(cur.h, r.high);
      cur.l = Math.min(cur.l, r.low);
      cur.c = r.close;
      cur.v = (cur.v ?? 0) + (Number.isFinite(r.volume) ? r.volume : 0);
    }
  }
  return [...groups.values()].sort((a, b) => a.t - b.t);
}

/** True if every bar start is a session bucket (11:00/12:00/13:00/14:00 NPT for 60m). */
export function isSessionAlignedBar(t: number, minutes: number): boolean {
  if (!isNepseSessionMinute(t)) return false;
  return sessionBucketStart(t, minutes) === t;
}
