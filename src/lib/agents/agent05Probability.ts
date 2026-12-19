import { makeEnvelope, type DataStatus } from "./envelope";

export interface ProbabilityResult {
  estimated_prob: number;
  backtest_wr: number;
  forward_wr: number;
  sample_size: number;
  overfit_flag: boolean;
  calibration_notes: string;
}

export function runProbability(wins: number, total: number): ProbabilityResult {
  const wr = total > 0 ? wins / total : 0;
  return {
    estimated_prob: wr,
    backtest_wr: wr,
    forward_wr: 0,
    sample_size: total,
    overfit_flag: total < 30,
    calibration_notes: total < 30 ? "low_sample" : "ok",
  };
}

export function envelope(runId: string, key: string, r: ProbabilityResult, dataStatus: DataStatus) {
  return makeEnvelope("agent05", runId, key, dataStatus, r, r.estimated_prob, "OK");
}