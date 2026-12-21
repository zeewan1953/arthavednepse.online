// ─── Data-driven NEPSE trading calendar (pure part) ─────────────────────────
// Two inputs decide a trading day: a dated schedule table (the trading week
// changed over the years) and the days that actually have trades in the stored
// market data. The data lookup lives in calendarData.ts so this file stays
// pure and testable.

export type ScheduleRegime = { from: string; to: string | null; weekdays: number[]; label: string; verified: boolean };

/**
 * Dated schedule changes. Verified: the trading week moved to Monday–Friday on
 * 6 April 2026. The earlier Sunday–Thursday regime comes from older NEPSE
 * practice and is flagged unverified (no official notice was retrieved).
 */
export const SCHEDULE_REGIMES: ScheduleRegime[] = [
  { from: "0000-01-01", to: "2026-04-05", weekdays: [0, 1, 2, 3, 4], label: "आइत–बिहि (पुरानो)", verified: false },
  { from: "2026-04-06", to: null, weekdays: [1, 2, 3, 4, 5], label: "सोम–शुक्र", verified: true },
];

export function regimeFor(dateIso: string): ScheduleRegime {
  for (const r of SCHEDULE_REGIMES) {
    if (dateIso >= r.from && (r.to === null || dateIso <= r.to)) return r;
  }
  return SCHEDULE_REGIMES[SCHEDULE_REGIMES.length - 1];
}

/** Weekday rule only (no holiday list, no data check). */
export function isScheduledTradingDay(dateIso: string): boolean {
  const d = new Date(`${dateIso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return false;
  return regimeFor(dateIso).weekdays.includes(d.getUTCDay());
}

/** Count sessions in a struck list between two ISO dates (both ends included). */
export function countSessionsIn(days: string[], fromIso: string, toIso: string): number {
  return days.filter((d) => d >= fromIso && d <= toIso).length;
}

/** The session after a date from a struck list, or null. */
export function nextSessionIn(days: string[], dateIso: string): string | null {
  for (const d of days) if (d > dateIso) return d;
  return null;
}

/** Add N real sessions from a struck list. Falls back to the last known day. */
export function addSessionsIn(days: string[], dateIso: string, n: number): string {
  const after = days.filter((d) => d > dateIso);
  if (!after.length) return dateIso;
  return after[Math.min(Math.max(0, n) - 1, after.length - 1)];
}
