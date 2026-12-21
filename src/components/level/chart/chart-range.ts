import type { ChartRange } from "./ChartBottomBar";

export const RANGE_RESOLUTION: Record<ChartRange, string> = {
  "5y": "1D", "1y": "1D", "6m": "1D", "3m": "1D", "1m": "1D", "5d": "15", "1d": "1",
};

/** Find a start bar using only the actual timestamps in the series. */
export function rangeStartIndex(bars: Array<{ t: number }>, range: ChartRange): number {
  if (!bars.length) return 0;
  const last = bars[bars.length - 1].t;
  if (range === "1d" || range === "5d") {
    const day = (t: number) => Math.floor((t + 20700) / 86400);
    const days = range === "1d" ? 1 : 5;
    let current = day(last), count = 1, i = bars.length - 1;
    while (i > 0) {
      const prev = day(bars[i - 1].t);
      if (prev !== current) {
        if (count >= days) break;
        current = prev;
        count++;
      }
      i--;
    }
    return i;
  }
  const months = { "5y": 60, "1y": 12, "6m": 6, "3m": 3, "1m": 1 }[range];
  const d = new Date(last * 1000);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - months);
  const end = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, end));
  const target = d.getTime() / 1000;
  let i = 0;
  while (i < bars.length - 1 && bars[i].t < target) i++;
  return i;
}
