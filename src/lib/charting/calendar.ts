/**
 * NEPSE trading calendar rules in one place.
 *
 * NEPSE trades Monday to Friday (since 6 Apr 2026). Saturday and Sunday are
 * closed. Public holidays come from the project's existing holiday list until
 * a verified calendar table is loaded.
 *
 * Pure (no `server-only` import) so unit tests and the intraday calendar can
 * reuse it. The UDF history route still only calls this server-side.
 */

import { isNepalHoliday } from "@/lib/market-hours";

/** Day of week in Nepal time (0 = Sunday). Noon NPT is the same calendar day in UTC. */
function nptWeekday(isoDate: string): number {
  return new Date(`${isoDate}T12:00:00+05:45`).getUTCDay();
}

/**
 * True when NEPSE holds a normal session on this date.
 *
 * The source returns bars for Friday sessions (for example 2026-12-04,
 * 2026-11-27) and the market status reports Friday closes, so Friday is a
 * trading day here. Saturday is always closed.
 */
export function isNepseTradingDay(isoDate: string, holidayList: Set<string> = new Set()): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return false;
  const dow = nptWeekday(isoDate);
  if (dow === 6 || dow === 0) return false; // Saturday and Sunday
  if (holidayList.has(isoDate)) return false;
  const d = new Date(`${isoDate}T12:00:00+05:45`);
  return !isNepalHoliday(d);
}

/** Session window in Asia/Kathmandu, in minutes from midnight. */
export const NEPSE_SESSION = { openMinute: 11 * 60, closeMinute: 15 * 60 } as const;
