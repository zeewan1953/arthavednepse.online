// Shared NPT-aware daily bar timestamps (used by server UDF/advanced routes
// and the browser datafeed so both use one identical conversion).
//
// A NEPSE trading date (YYYY-MM-DD) is a Nepal calendar date. Its daily bar
// timestamp is 00:00 Asia/Kathmandu (UTC+5:45) on that date, i.e. 18:15 UTC on
// the previous UTC day. With the symbol timezone set to Asia/Kathmandu this
// displays on the correct trading date with no one-day shift.
export const NPT_OFFSET_SEC = 5 * 3600 + 45 * 60; // UTC+5:45

/** Epoch seconds of 00:00 NPT for a YYYY-MM-DD trading date. */
export function nptDayStartSec(tradeDate: string): number {
  const utcMidnight = Date.parse(`${tradeDate}T00:00:00Z`);
  if (!Number.isFinite(utcMidnight)) return NaN;
  return Math.floor(utcMidnight / 1000) - NPT_OFFSET_SEC;
}

/** NPT calendar date (YYYY-MM-DD) of an epoch-second instant. */
export function nptDateOfSec(sec: number): string {
  return new Date((sec + NPT_OFFSET_SEC) * 1000).toISOString().slice(0, 10);
}

/** Parse a provider date string (ISO, space-separated or slash-separated) to
 *  the NPT-day-start epoch second. Falls back to the instant's NPT date. */
export function nptDayStartFromRaw(raw: string): number {
  const head = String(raw ?? "").trim().split(/[ T]/)[0].replace(/\//g, "-");
  if (/^\d{4}-\d{2}-\d{2}$/.test(head)) return nptDayStartSec(head);
  const t = Date.parse(String(raw));
  if (!Number.isFinite(t)) return NaN;
  return nptDayStartSec(nptDateOfSec(Math.floor(t / 1000)));
}
