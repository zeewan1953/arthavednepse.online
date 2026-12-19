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
  const lowSample = total < 30;
  const wilsonLow = total > 0 ? (wr + 1.96*1.96/(2*total) - 1.96*Math.sqrt(wr*(1-wr)/total + 1.96*1.96/(4*total*total))) / (1 + 1.96*1.96/total) : 0;
  return {
    estimated_prob: wr,
    backtest_wr: wr,
    forward_wr: 0,
    sample_size: total,
    overfit_flag: lowSample,
    calibration_notes: lowSample ? `LOW_SAMPLE (n=${total}<30); wilson_low=${wilsonLow.toFixed(3)}` : `ok; wilson_low=${wilsonLow.toFixed(3)}`,
  };
}

export function envelope(runId: string, key: string, r: ProbabilityResult, dataStatus: DataStatus) {
  return makeEnvelope("agent05", runId, key, dataStatus, r, r.estimated_prob, "OK");
}