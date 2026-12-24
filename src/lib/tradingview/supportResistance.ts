/**
 * Swing-high / swing-low levels for the chart's automatic support and
 * resistance lines. The caller draws the returned prices as normal chart
 * drawings, so users can drag them like any other line.
 */

export type SwingBar = { high: number; low: number; close: number };

export type SwingLevels = {
  supports: number[];
  resistances: number[];
};

function dedupeNear(levels: number[], tolerance = 0.002): number[] {
  const out: number[] = [];
  for (const level of levels) {
    if (!Number.isFinite(level) || level <= 0) continue;
    if (out.some((v) => Math.abs(v - level) / level < tolerance)) continue;
    out.push(level);
  }
  return out;
}

/**
 * A pivot needs `sensitivity` lower highs on both sides, so a larger value
 * gives fewer, stronger levels. `lookback` limits how many recent bars are
 * scanned. Both are evaluated on the bars of the current timeframe.
 */
export function findSwingLevels(
  bars: SwingBar[],
  lookback = 240,
  sensitivity = 3,
): SwingLevels {
  const side = Math.max(1, Math.round(sensitivity));
  const window = Math.max(side * 2 + 1, Math.min(Math.round(lookback), bars.length));
  const data = bars.slice(-window);
  if (data.length < side * 2 + 1) return { supports: [], resistances: [] };

  const highs: number[] = [];
  const lows: number[] = [];
  for (let i = side; i < data.length - side; i++) {
    let isHigh = true;
    let isLow = true;
    for (let j = i - side; j <= i + side; j++) {
      if (j === i) continue;
      if (data[j].high >= data[i].high) isHigh = false;
      if (data[j].low <= data[i].low) isLow = false;
      if (!isHigh && !isLow) break;
    }
    if (isHigh) highs.push(data[i].high);
    if (isLow) lows.push(data[i].low);
  }

  const price = data[data.length - 1].close;
  return {
    supports: dedupeNear(lows.filter((v) => v < price)).sort((a, b) => b - a).slice(0, 3),
    resistances: dedupeNear(highs.filter((v) => v > price)).sort((a, b) => a - b).slice(0, 3),
  };
}
