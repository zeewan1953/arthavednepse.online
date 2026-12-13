import "server-only";
import { MARKET_RULES } from "@/lib/level-trading/marketRules";

/**
 * Daily bar validation.
 *
 * A bar that breaks a hard rule is quarantined and never shown on the chart.
 * A soft problem (circuit limit, odd volume) marks the bar flagged but keeps
 * it visible with a data-quality entry.
 */

export type DailyBar = {
  symbol: string;
  tradeDate: string; // YYYY-MM-DD
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  prevClose: number | null;
  volume: number | null;
  turnover: number | null;
  trades: number | null;
};

export type Issue = {
  check: string;
  severity: "warn" | "error";
  detail?: string;
};

export type ValidationResult = {
  status: "ok" | "flagged" | "quarantined";
  issues: Issue[];
};

export type ValidationOptions = {
  /** the date is in the market calendar as a trading day */
  isTradingDay?: boolean;
  /** a corporate action or IPO first day explains a large move */
  exemptCircuit?: boolean;
  /** average price for the turnover cross-check */
  avgPrice?: number;
  /** index rows: volume and turnover cover all stocks, not this index level */
  skipTurnoverCheck?: boolean;
};

export function validateDailyBar(bar: DailyBar, opts: ValidationOptions = {}): ValidationResult {
  const issues: Issue[] = [];
  const { open, high, low, close } = bar;

  if (open == null || high == null || low == null || close == null) {
    issues.push({ check: "ohlc_missing", severity: "error" });
  } else {
    if (!(low > 0)) issues.push({ check: "low_positive", severity: "error", detail: String(low) });
    if (high < Math.max(open, close)) {
      issues.push({ check: "high_ge_open_close", severity: "error", detail: `h=${high} o=${open} c=${close}` });
    }
    if (low > Math.min(open, close)) {
      issues.push({ check: "low_le_open_close", severity: "error", detail: `l=${low} o=${open} c=${close}` });
    }
  }

  if (bar.volume != null && bar.volume < 0) {
    issues.push({ check: "volume_non_negative", severity: "error", detail: String(bar.volume) });
  }

  // Turnover should be close to volume × average price. A warn only.
  if (!opts.skipTurnoverCheck && bar.volume != null && bar.turnover != null && bar.volume > 0 && bar.turnover > 0) {
    const avg = opts.avgPrice ?? (high != null && low != null && close != null ? (high + low + close) / 3 : null);
    if (avg && avg > 0) {
      const implied = bar.volume * avg;
      const diff = Math.abs(bar.turnover - implied) / implied;
      if (diff > 0.05) {
        issues.push({ check: "turnover_vs_volume", severity: "warn", detail: `${(diff * 100).toFixed(1)}% off` });
      }
    }
  }

  // NEPSE circuit limit: 15% from previous close (since 20 Apr 2026).
  if (bar.prevClose != null && bar.prevClose > 0 && close != null && !opts.exemptCircuit) {
    const move = Math.abs(close / bar.prevClose - 1);
    if (move > MARKET_RULES.dailyPriceLimitPct / 100 + 1e-9) {
      issues.push({ check: "circuit_limit", severity: "warn", detail: `${(move * 100).toFixed(2)}% move` });
    }
  }

  // The provider sometimes returns a real session on a date our local holiday
  // list calls closed (for example 2026-01-29 with live volume). The provider
  // is the source of truth, so keep the bar and warn instead of dropping it.
  if (opts.isTradingDay === false) {
    issues.push({ check: "not_a_trading_day", severity: "warn", detail: bar.tradeDate });
  }

  // A date far in the future cannot be a real session.
  const today = new Date().toISOString().slice(0, 10);
  if (bar.tradeDate > today) {
    issues.push({ check: "future_date", severity: "error", detail: bar.tradeDate });
  }

  const status = issues.some((i) => i.severity === "error")
    ? "quarantined"
    : issues.length > 0
      ? "flagged"
      : "ok";

  return { status, issues };
}
