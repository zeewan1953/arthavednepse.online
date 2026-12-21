// ─── History depth ──────────────────────────────────────────────────────────
// How much real daily history a stock has. The engine analyses whatever
// exists: full lifetime first, then 1 year, 6 months, 3 months, 1 month.
// A stock with less than the minimum is reported, never hidden.

import type { Bar } from "./types";

export type HistoryTier = "1_year_plus" | "6_months" | "3_months" | "1_month" | "under_1_month";

export type HistoryInfo = {
  first_date: string | null;
  last_date: string | null;
  bars: number;
  tier: HistoryTier;
  tier_label: string;
  meets_minimum: boolean;
  meets_year: boolean;
};

export function historyInfo(bars: Bar[], minDays: number): HistoryInfo {
  const n = bars.length;
  const tier: HistoryTier =
    n >= 252 ? "1_year_plus" : n >= 126 ? "6_months" : n >= 63 ? "3_months" : n >= 21 ? "1_month" : "under_1_month";
  const tier_label =
    tier === "1_year_plus"
      ? "1 year or more (full stored history)"
      : tier === "6_months"
        ? "about 6 months"
        : tier === "3_months"
          ? "about 3 months"
          : tier === "1_month"
            ? "about 1 month"
            : "less than 1 month";
  return {
    first_date: n ? bars[0].date : null,
    last_date: n ? bars[n - 1].date : null,
    bars: n,
    tier,
    tier_label,
    meets_minimum: n >= minDays,
    meets_year: n >= 252,
  };
}
