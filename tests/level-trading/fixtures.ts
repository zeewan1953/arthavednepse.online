// Deterministic fixtures for unit tests only. The app never uses these.

import type { Bar } from "@/lib/level-trading/types";

/** ISO date for a weekday offset (Mon–Fri), starting at `start`. */
export function tradingDates(n: number, start = "2025-01-06"): string[] {
  const out: string[] = [];
  const d = new Date(`${start}T00:00:00Z`);
  while (out.length < n) {
    const wd = d.getUTCDay();
    if (wd >= 1 && wd <= 5) out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

/** Smoothly rising bars: +0.35% a day, small range. */
export function uptrend(n = 300, startPrice = 500): Bar[] {
  const dates = tradingDates(n);
  return dates.map((date, i) => {
    const close = startPrice * Math.pow(1.0035, i);
    const open = close * 0.999;
    return { date, open, high: close * 1.004, low: open * 0.996, close, volume: 5000 + (i % 7) * 100 };
  });
}

/**
 * A base then a breakout: 240 rising bars, then a 10-day tight range, then one
 * bar that closes above the base high on 1.8× volume. This must trigger R4(b).
 */
export function breakoutBars(): Bar[] {
  const bars = uptrend(260);
  const last = bars[bars.length - 1];
  const base = last.close;
  const dates = tradingDates(12, "2026-01-05");
  const tail: Bar[] = dates.map((date, i) => {
    const close = base * (1 + (i % 3) * 0.0008);
    return { date, open: close * 0.999, high: close * 1.0015, low: close * 0.9985, close, volume: 4000 };
  });
  const prev = tail[tail.length - 1];
  const breakoutDate = tradingDates(1, "2026-01-21")[0];
  tail.push({
    date: breakoutDate,
    open: prev.close * 1.001,
    high: prev.close * 1.03,
    low: prev.close * 1.0005,
    close: prev.close * 1.025,
    volume: 9000,
  });
  return [...bars, ...tail];
}

/** Health-check input that passes R1–R6 (used to test zone maths). */
export function evalInput(bars = breakoutBars()) {
  const asOf = bars[bars.length - 1].date;
  return {
    bars,
    indexBars: uptrend(400, 2000).filter((b) => b.date <= asOf),
    sectorReturns: { short: [1, 2, 3], long: [4, 5, 6] },
    indexReturn: { short: 1, long: 2 },
    fundamentals: { eps: 30, pe: 12, roe: null, sectorPe: 20 },
    events: { bookClosureDate: null, seriousNegativeNews: null, newsAvailable: true },
    asOf,
  };
}
