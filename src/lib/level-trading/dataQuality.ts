// ─── Data quality gate ──────────────────────────────────────────────────────
// A stock either has enough real, clean history or it is reported as
// "insufficient_data". Nothing is guessed, filled or zeroed.

import { MARKET_RULES, isLimitLock } from "./marketRules";
import type { Bar } from "./types";

export type QualityIssue = {
  code:
    | "short_history"
    | "missing_fields"
    | "zero_price"
    | "bad_ohlc"
    | "date_gaps"
    | "non_trading_day"
    | "limit_locks"
    | "unadjusted_jump"
    | "duplicate_dates"
    | "suspended";
  severity: "block" | "warn";
  detail: string;
};

export type DataQuality = {
  ok: boolean;
  completenessPct: number;
  bars: number;
  gaps: number;
  limitLocks60: number;
  suspendedDays: number | null;
  issues: QualityIssue[];
  status: "ok" | "insufficient_data";
  note: string;
};

/** Expected sessions between two ISO dates (weekday rule; holidays unknown). */
export function expectedSessions(fromIso: string, toIso: string): number {
  const a = new Date(`${fromIso}T00:00:00Z`).getTime();
  const b = new Date(`${toIso}T00:00:00Z`).getTime();
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return 0;
  let n = 0;
  for (let t = a; t <= b; t += 86_400_000) {
    const wd = new Date(t).getUTCDay();
    if (MARKET_RULES.tradingWeekdays.includes(wd)) n++;
  }
  return n;
}

/**
 * Check one symbol's real daily bars.
 * `minHistoryDays` comes from the strategy config; the caller passes it so the
 * gate and the rulebook always agree.
 */
export function assessDataQuality(bars: Bar[], minHistoryDays: number): DataQuality {
  const issues: QualityIssue[] = [];
  const clean = bars.filter((b) => Number.isFinite(b.close) && b.close > 0);

  if (clean.length < minHistoryDays) {
    issues.push({
      code: "short_history",
      severity: "block",
      detail: `${clean.length} real daily bars (need ${minHistoryDays})`,
    });
  }

  // Missing or invalid fields must never become a zero bar.
  let missing = 0;
  let badOhlc = 0;
  for (const b of bars) {
    if (![b.open, b.high, b.low, b.close].every((v) => Number.isFinite(v) && v > 0)) missing++;
    else if (b.high < Math.max(b.open, b.close) || b.low > Math.min(b.open, b.close) || b.high < b.low) badOhlc++;
  }
  if (missing > 0) issues.push({ code: "missing_fields", severity: "warn", detail: `${missing} bars with missing OHLC (dropped, not zeroed)` });
  if (badOhlc > 0) issues.push({ code: "bad_ohlc", severity: "warn", detail: `${badOhlc} bars with impossible OHLC` });

  // Duplicate dates break swing and volume maths.
  const dupes = clean.length - new Set(clean.map((b) => b.date)).size;
  if (dupes > 0) issues.push({ code: "duplicate_dates", severity: "block", detail: `${dupes} duplicate trade dates` });

  // Date gaps: compare sessions present with sessions expected in the window.
  const window = clean.slice(-120);
  let gaps = 0;
  if (window.length > 1) {
    const expected = expectedSessions(window[0].date, window[window.length - 1].date);
    gaps = Math.max(0, expected - window.length);
    const gapPct = expected > 0 ? (gaps / expected) * 100 : 0;
    if (gapPct > 8) issues.push({ code: "date_gaps", severity: "warn", detail: `${gaps} missing sessions in the last 120 (${gapPct.toFixed(1)}%)` });
  }

  let limitLocks60 = 0;
  const last60 = clean.slice(-60);
  for (let i = 1; i < last60.length; i++) {
    if (isLimitLock(last60[i - 1].close, last60[i].close)) limitLocks60++;
  }
  if (limitLocks60 > 3) issues.push({ code: "limit_locks", severity: "warn", detail: `${limitLocks60} limit-locked days in the last 60` });

  // A jump no ordinary session can make is a corporate action that the stored
  // series may not have adjusted. Flag it; never silently adjust a price.
  let unadjusted = 0;
  for (let i = 1; i < clean.length; i++) {
    const move = Math.abs(clean[i].close / clean[i - 1].close - 1) * 100;
    if (move > MARKET_RULES.dailyPriceLimitPct + 5) unadjusted++;
  }
  if (unadjusted > 0) issues.push({ code: "unadjusted_jump", severity: "warn", detail: `${unadjusted} jumps larger than the daily limit — bonus/right split may not be adjusted` });

  // Non-trading weekdays (Friday/Saturday sessions ended in 2026).
  const offDay = clean.filter((b) => {
    const wd = new Date(`${b.date}T00:00:00Z`).getUTCDay();
    return !MARKET_RULES.tradingWeekdays.includes(wd);
  }).length;
  if (offDay > 0) issues.push({ code: "non_trading_day", severity: "warn", detail: `${offDay} bars on a non-trading weekday` });

  // Long silence at the tail = suspended or delisted.
  let suspendedDays: number | null = null;
  if (clean.length > 1) {
    const last = clean[clean.length - 1].date;
    suspendedDays = expectedSessions(last, new Date().toISOString().slice(0, 10));
    if (suspendedDays > 10) issues.push({ code: "suspended", severity: "warn", detail: `no bar for ${suspendedDays} trading sessions` });
  }

  // Completeness: real bars versus the sessions expected across the history.
  const completenessPct =
    clean.length > 1
      ? Math.min(
          100,
          Math.round(
            (clean.length / Math.max(1, expectedSessions(clean[0].date, clean[clean.length - 1].date))) * 100,
          ),
        )
      : 0;

  const blocked = issues.some((i) => i.severity === "block");
  const usable = !blocked && clean.length >= minHistoryDays;

  return {
    ok: usable,
    completenessPct,
    bars: clean.length,
    gaps,
    limitLocks60,
    suspendedDays,
    issues,
    status: usable ? "ok" : "insufficient_data",
    note: usable
      ? `${clean.length} real bars, ${completenessPct}% complete`
      : issues.map((i) => i.detail).join("; ") || "insufficient data",
  };
}

/** Drop invalid bars before any maths. Never substitute a zero. */
export function cleanBars(bars: Bar[]): Bar[] {
  return bars
    .filter(
      (b) =>
        Number.isFinite(b.open) &&
        Number.isFinite(b.high) &&
        Number.isFinite(b.low) &&
        Number.isFinite(b.close) &&
        b.close > 0 &&
        b.high >= b.low,
    )
    .sort((a, b) => a.date.localeCompare(b.date))
    .filter((b, i, arr) => i === 0 || b.date !== arr[i - 1].date);
}
