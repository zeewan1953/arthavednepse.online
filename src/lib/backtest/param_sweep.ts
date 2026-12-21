/**
 * Coarse parameter-neighbourhood stability check.
 *
 * A parameter value is accepted only when its neighbours form a plateau.
 * A single lucky spike is rejected. Pure functions only.
 */

export type SweepPoint = {
  value: number;
  n: number;
  winRate: number;
  profitFactor: number | null;
  expectancy: number;
  maxDrawdownPct: number;
};

export type SweepResult = {
  paramName: string;
  points: SweepPoint[];
  best: SweepPoint | null;
  stable: boolean;
  plateau: number[];
  rejected: { value: number; reason: string }[];
  note: string;
};

/**
 * A point is plateau-stable when it and both neighbours have positive expectancy,
 * and the mean expectancy of the 3-point neighbourhood is at least 85% of the peak.
 */
export function sweepStability(paramName: string, points: SweepPoint[]): SweepResult {
  const sorted = [...points].sort((a, b) => a.value - b.value);
  const rejected: { value: number; reason: string }[] = [];
  const plateau: number[] = [];
  let best: SweepPoint | null = null;
  for (const p of sorted) if (!best || p.expectancy > best.expectancy) best = p;

  if (sorted.length < 3) {
    return { paramName, points: sorted, best, stable: false, plateau, rejected: sorted.map((p) => ({ value: p.value, reason: "NEED_AT_LEAST_3_VALUES" })), note: "Too few parameter values to judge stability." };
  }

  for (let i = 1; i < sorted.length - 1; i++) {
    const a = sorted[i - 1], b = sorted[i], c = sorted[i + 1];
    const neighbourMean = (a.expectancy + b.expectancy + c.expectancy) / 3;
    const allPositive = a.expectancy > 0 && b.expectancy > 0 && c.expectancy > 0;
    const enoughSample = a.n >= 20 && b.n >= 20 && c.n >= 20;
    if (allPositive && enoughSample && best && neighbourMean >= 0.85 * Math.max(best.expectancy, 0.0001)) {
      plateau.push(b.value);
    } else {
      let reason = "NOT_PLATEAU";
      if (!allPositive) reason = "NEIGHBOUR_EXPECTANCY_NOT_POSITIVE";
      else if (!enoughSample) reason = "LOW_SAMPLE";
      rejected.push({ value: b.value, reason });
    }
  }
  const stable = plateau.length > 0 && (!best || plateau.includes(best.value));
  return {
    paramName,
    points: sorted,
    best,
    stable,
    plateau,
    rejected,
    note: stable
      ? "Best value sits on a stable plateau."
      : "Best value is a spike or the neighbourhood is unstable. Do not promote.",
  };
}
