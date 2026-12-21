// ─── Bonus / right / dividend price adjustment ──────────────────────────────
// Stored prices are the prices that traded that day. A bonus or right issue
// makes a jump that is not a market move, so indicators must use an adjusted
// series. Adjustment is applied backwards: today's price is unchanged and
// older prices are divided by the cumulative factor.

import type { Bar } from "./types";

export type CorporateAction = {
  symbol: string;
  action: string;
  bonus_pct: number | null;
  /** Cash dividend in Rs per share (1 share = Rs 100 face value). */
  cash_per_share?: number | null;
  cash_pct?: number | null;
  book_closure_date: string | null;
};

const FACE_VALUE_RS = 100;

/**
 * Adjustment factor introduced by one event.
 * Bonus: price is multiplied by 1 / (1 + bonus%).
 * Cash: (price − cash dividend) / price, using the close before the closure.
 * Right: not modelled (the subscription price is not stored) — flagged.
 */
export function eventFactor(action: CorporateAction, closeBefore: number | null): number {
  const bonus = (action.bonus_pct ?? 0) / 100;
  const cashPerShare = action.cash_per_share ?? ((action.cash_pct ?? 0) / 100) * FACE_VALUE_RS;
  let factor = 1 / (1 + Math.max(0, bonus));
  // A cash dividend larger than 10% of the price is a data error in the
  // source (percent vs rupees). Never let it crush the price history.
  const cashSane = closeBefore !== null && cashPerShare > 0 && cashPerShare <= closeBefore * 0.1;
  if (cashSane) factor *= (closeBefore! - cashPerShare) / closeBefore!;
  // No single event may halve the price: anything below 0.5 is suspect.
  return Math.min(1, Math.max(0.5, factor));
}

function isRight(action: CorporateAction): boolean {
  return /right/i.test(action.action ?? "");
}

/**
 * Adjusted daily bars, oldest first. The newest bar keeps its real price;
 * every bar before an event is scaled so the series is continuous.
 * Pure: the same input always gives the same output.
 */
export function adjustedBars(
  bars: Bar[],
  actions: CorporateAction[],
): { bars: Bar[]; applied: number; rightIssues: number; events: Array<{ date: string; factor: number }> } {
  if (!actions.length || bars.length < 2) return { bars, applied: 0, rightIssues: 0, events: [] };
  const out: Bar[] = bars.map((b) => ({ ...b }));
  const events: Array<{ date: string; factor: number }> = [];
  let applied = 0;
  let rightIssues = 0;
  const handled = new Set<number>();

  for (let i = 1; i < bars.length; i++) {
    const exDate = bars[i].date;
    for (let k = 0; k < actions.length; k++) {
      if (handled.has(k)) continue;
      const a = actions[k];
      const bcd = a.book_closure_date;
      if (!bcd || bcd > exDate) continue;
      handled.add(k);
      if (isRight(a)) {
        rightIssues++;
        continue;
      }
      const f = eventFactor(a, bars[i - 1].close);
      if (!(f > 0) || Math.abs(f - 1) < 1e-9) continue;
      // A real cash dividend above 10% of price is not applied (source error).
      const rawCash = a.cash_per_share ?? ((a.cash_pct ?? 0) / 100) * FACE_VALUE_RS;
      if (rawCash > 0 && bars[i - 1].close > 0 && rawCash > bars[i - 1].close * 0.1) {
        events.push({ date: exDate, factor: 1 });
        continue;
      }
      // The factor multiplies prices BEFORE the ex-date into today's scale
      // (a 25% bonus gives 0.8, so Rs 100 becomes Rs 80).
      for (let j = 0; j < i; j++) {
        out[j] = {
          ...out[j],
          open: out[j].open * f,
          high: out[j].high * f,
          low: out[j].low * f,
          close: out[j].close * f,
        };
      }
      applied++;
      events.push({ date: exDate, factor: Math.round(f * 1e6) / 1e6 });
    }
  }
  return { bars: out, applied, rightIssues, events };
}

/** Raw close-to-close move at a date (test helper). */
export function jumpPct(bars: Bar[], atIso: string): number | null {
  const i = bars.findIndex((b) => b.date >= atIso);
  if (i <= 0) return null;
  const prev = bars[i - 1].close;
  const now = bars[i].close;
  if (!(prev > 0)) return null;
  return Math.round((now / prev - 1) * 10000) / 100;
}
