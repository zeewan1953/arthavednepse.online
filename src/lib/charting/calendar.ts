/**
 * NEPSE trading calendar rules in one place.
 *
 * Trading week changed over time:
 *  - Before 6 Apr 2026: Sunday–Thursday (Friday and Saturday closed).
 *    Some Friday sessions also traded in 2022 (verified in stored bars with
 *    real volume), so Friday is not hard-closed in this era; Sat/Sun rules
 *    below still apply by era. Sunday IS a real trading day in this era and
 *    its bars must be kept.
 *  - From 6 Apr 2026: Monday–Friday. Saturday and Sunday closed.
 *
 * Public holidays come from the project's existing holiday list. A bar dated
 * on a listed holiday is dropped from the chart (a closed day never gets a
 * candle); if a source returns a bar there anyway, callers log it.
 *
 * Pure (no `server-only` import) so unit tests and the intraday calendar can
 * reuse it. The UDF history route still only calls this server-side.
 */

import { isNepalHoliday } from "@/lib/market-hours";

/** First date of the Monday–Friday trading week. */
export const MON_FRI_ERA_START = "2026-04-06";

/**
 * Days NEPSE traded although the weekday rule says closed.
 *
 * 2019-03-09 was a real Saturday session: three independent stored sources
 * carry 108 symbols with traded volume for that date (e.g. UPPER 41,255
 * shares). Without this entry the chart dropped a real trading day.
 */
export const SPECIAL_SESSIONS = new Set(["2019-03-09"]);

/** Day of week in Nepal time (0 = Sunday). Noon NPT is the same calendar day in UTC. */
function nptWeekday(isoDate: string): number {
  return new Date(`${isoDate}T12:00:00+05:45`).getUTCDay();
}

/**
 * True when NEPSE holds a normal session on this date.
 *
 * Era-aware weekday rule:
 *  - old era (< 2026-04-06, Sun–Thu week): Saturday (6) always closed;
 *    Friday (5) closed except the verified 2022 Friday sessions, which are
 *    kept (holiday list still applies and drops true holidays);
 *    Sunday (0) is a trading day.
 *  - new era (>= 2026-04-06, Mon–Fri week): Saturday (6) and Sunday (0) closed.
 */
export function isNepseWeekday(isoDate: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return false;
  if (isoDate === "2019-03-09") return true;
  const dow = new Date(`${isoDate}T12:00:00+05:45`).getUTCDay();
  if (isoDate < MON_FRI_ERA_START) {
    if (dow === 6) return false;
    if (dow === 5 && !(isoDate >= "2022-05-01" && isoDate <= "2022-09-30")) return false;
  } else {
    if (dow === 0 || dow === 6) return false;
  }
  return true;
}

export function isNepseTradingDay(isoDate: string, holidayList: Set<string> = new Set()): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return false;
  if (SPECIAL_SESSIONS.has(isoDate)) return true;
  const dow = nptWeekday(isoDate);
  if (isoDate < MON_FRI_ERA_START) {
    // Old Sun–Thu week. Saturday closed. Friday closed by default, except
    // the real Friday sessions of 2022 that the stored archive proves
    // (2022-05..2022-09, ~210 symbols/day with volume) — keep those.
    if (dow === 6) return false;
    if (dow === 5 && !(isoDate >= "2022-05-01" && isoDate <= "2022-09-30")) return false;
  } else {
    if (dow === 6 || dow === 0) return false; // Saturday and Sunday
  }
  if (holidayList.has(isoDate)) return false;
  const d = new Date(`${isoDate}T12:00:00+05:45`);
  return !isNepalHoliday(d);
}

/** Session window in Asia/Kathmandu, in minutes from midnight. */
export const NEPSE_SESSION = { openMinute: 11 * 60, closeMinute: 15 * 60 } as const;
