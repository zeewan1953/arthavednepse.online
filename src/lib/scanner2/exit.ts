import type { ScanConfig } from "./types";

export type TrailState = {
  stage: 0 | 1 | 2 | 3;
  stop: number;
  highestClose: number;
  lowestLow5: number;
};

export function ratchetStop(state: TrailState, entry: number, currentR: number, atr: number, config: ScanConfig): TrailState {
  const R = entry - state.stop; // risk per share (positive)
  const risk = R > 0 ? R : 1;
  let stage = state.stage;
  let stop = state.stop;
  const hc = Math.max(state.highestClose, entry);
  const ll5 = state.lowestLow5;

  if (currentR >= 4) stage = 3;
  else if (currentR >= 2) stage = Math.max(stage, 2) as 0 | 1 | 2 | 3;
  else if (currentR >= 1) stage = Math.max(stage, 1) as 0 | 1 | 2 | 3;

  let computed = stop;
  if (stage === 0) {
    computed = state.stop; // unchanged
  } else if (stage === 1) {
    computed = entry + (config.FEE_PCT / 100) * entry; // breakeven + fee buffer (approx)
  } else if (stage === 2) {
    computed = Math.max(hc - config.TRAIL_ATR_MULT_2R * atr, ll5);
  } else if (stage === 3) {
    computed = Math.max(hc - config.TRAIL_ATR_MULT_EXT * atr, ll5);
    // never below stage2 stop: enforce by max with previous
  }
  // ratchet up only
  const newStop = Math.max(stop, computed);
  // stage3 cannot go below stage2-equivalent: ensure not lower than stage2 calc
  return { stage, stop: newStop, highestClose: hc, lowestLow5: ll5 };
}

export function timeStop(currentR: number, daysHeld: number, config: ScanConfig): boolean {
  return daysHeld >= config.TIME_STOP_DAYS && currentR < config.TIME_STOP_MIN_R;
}

export function climaxExit(consecutiveCircuitUpDays: number, rsi: number, volumeSpike: boolean): boolean {
  return consecutiveCircuitUpDays >= 3 || (rsi > 85 && volumeSpike);
}