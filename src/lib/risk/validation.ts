export type PositionType = "LONG" | "SHORT" | "BEARISH";

export type LevelsValidation = {
  ok: boolean;
  reasons: string[];
};

export function validateLevels(
  positionType: PositionType,
  entry: number,
  sl: number,
  targets: number[],
): LevelsValidation {
  const reasons: string[] = [];
  if (!Number.isFinite(entry) || entry <= 0) reasons.push("invalid entry");
  if (!Number.isFinite(sl) || sl <= 0) reasons.push("invalid stop loss");
  for (const t of targets) if (!Number.isFinite(t) || t <= 0) reasons.push("invalid target");
  if (reasons.length) return { ok: false, reasons };

  const risk = positionType === "LONG" ? entry - sl : sl - entry;
  if (risk <= 0) reasons.push("zero or negative risk");

  if (positionType === "LONG") {
    if (sl >= entry) reasons.push("LONG stop loss must be below entry");
    for (const t of targets) if (t <= entry) reasons.push("LONG target must be above entry");
  } else if (positionType === "SHORT" || positionType === "BEARISH") {
    if (sl <= entry) reasons.push("SHORT stop loss must be above entry");
    for (const t of targets) if (t >= entry) reasons.push("SHORT target must be below entry");
  } else {
    reasons.push("invalid position direction");
  }
  return { ok: reasons.length === 0, reasons };
}

export function computeRR(
  positionType: PositionType,
  entry: number,
  sl: number,
  target: number,
): number {
  const risk = positionType === "LONG" ? entry - sl : sl - entry;
  const reward = positionType === "LONG" ? target - entry : entry - target;
  if (risk <= 0) return 0;
  return reward / risk;
}

export type RRFilterResult = {
  pass: boolean;
  rrT1: number;
  rrT2: number;
  rrT3: number;
  selectedTarget: number | null;
  selectedRR: number | null;
  reason: string | null;
};

export function rrFilter(
  positionType: PositionType,
  entry: number,
  sl: number,
  t1: number,
  t2: number,
  t3: number,
  minRR = 2.0,
): RRFilterResult {
  const lv = validateLevels(positionType, entry, sl, [t1, t2, t3]);
  if (!lv.ok) {
    return { pass: false, rrT1: 0, rrT2: 0, rrT3: 0, selectedTarget: null, selectedRR: null, reason: lv.reasons.join("; ") };
  }
  const r1 = computeRR(positionType, entry, sl, t1);
  const r2 = computeRR(positionType, entry, sl, t2);
  const r3 = computeRR(positionType, entry, sl, t3);
  // nearest qualifying target (by reward distance) with RR >= minRR
  const candidates: { t: number; rr: number; dist: number }[] = [];
  if (r1 >= minRR) candidates.push({ t: t1, rr: r1, dist: Math.abs(t1 - entry) });
  if (r2 >= minRR) candidates.push({ t: t2, rr: r2, dist: Math.abs(t2 - entry) });
  if (r3 >= minRR) candidates.push({ t: t3, rr: r3, dist: Math.abs(t3 - entry) });
  if (!candidates.length) {
    return { pass: false, rrT1: r1, rrT2: r2, rrT3: r3, selectedTarget: null, selectedRR: null, reason: "all targets below minimum R/R 2.00" };
  }
  candidates.sort((a, b) => a.dist - b.dist);
  const sel = candidates[0];
  return { pass: true, rrT1: r1, rrT2: r2, rrT3: r3, selectedTarget: sel.t, selectedRR: sel.rr, reason: null };
}
