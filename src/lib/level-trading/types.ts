// ─── Level Trading types ────────────────────────────────────────────────────
// Every field is produced by deterministic code from real NEPSE data. null
// means "not known" and is shown as "—". Nothing here is estimated silently.

export type Grade = "A" | "B" | "C";
export type PickStatus = "experimental" | "verified";
export type RuleId = "R1" | "R2" | "R3" | "R4" | "R5" | "R6" | "R7" | "R8";

/**
 * Prompt 1.10 §A — confirmation stage of a pick.
 * - EARLY (Stage 1): the existing R1–R6/R8 core pick, trigger present now.
 * - CONFIRMED (Stage 2): EARLY plus ALL THREE confirm conditions:
 *   (1) DMA/TMA bullish crossover EVENT within the last K trading days,
 *   (2) close above the Supertrend line (ATR 10, ×1.4, exact),
 *   (3) OBV confirmation (rising, above average or 10-day high, no veto).
 * - WATCH: exactly two of the three conditions (missing trigger shown, one-tap
 *   alert possible). Stage 1 EARLY signals remain the entry; Stage 2 is the
 *   confirmation tier shown alongside.
 */
export type ConfirmStage = "EARLY" | "CONFIRMED" | "WATCH" | "NONE";

export type ConfirmEvidence = {
  stage: ConfirmStage;
  /** The three exact conditions of Prompt 1.10 §A. */
  cross: { pass: boolean | null; cross_date: string | null; days_since_cross: number | null; window_days: number; note_ne: string };
  supertrend: { pass: boolean | null; line: number | null; close: number | null; atr_period: number; multiplier: number; note_ne: string };
  obv: { pass: boolean | null; rising: boolean | null; above_avg: boolean | null; ten_day_high_break: boolean | null; bearish_divergence_veto: boolean | null; note_ne: string };
  /** Which condition(s) are missing (empty when CONFIRMED). */
  missing: string[];
  note_ne: string;
};

export type Bar = {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

export type Zone = { low: number; high: number };

export type RuleEvidence = {
  rule: RuleId;
  name: string;
  pass: boolean;
  /** The numbers the decision used (rule inputs). */
  value: string;
  /** The threshold that decided it. */
  threshold: string;
};

export type EvidenceSnapshot = {
  id: string;
  scanDate: string;
  symbol: string;
  strategyVersion: string;
  rules: RuleEvidence[];
  /** Everything numeric the pick used, so it can be re-checked later. */
  inputs: Record<string, number | string | null>;
  createdAt: number;
};

export type Target = {
  label: "T1" | "T2";
  zone: Zone;
  rMultiple: number | null;
  reachRatePct: number | null;
  reachSamples: number | null;
};

export type PickOutcome = {
  orderState: "none" | "open" | "filled" | "closed" | "cancelled";
  fillSummary: string | null;
  result: "win" | "loss" | "open" | null;
  netPnlRs: number | null;
};

export type LevelPick = {
  pick_id: string;
  generated_at: number;
  scan_date: string;
  symbol: string;
  name: string;
  sector: string | null;
  strategy_version: string;
  status: PickStatus;
  grade: Grade;
  buy_zone: Zone;
  do_not_chase: number;
  stop_zone: Zone;
  targets: Target[];
  reward_risk: number | null;
  hold_min_days: number;
  hold_target_days: [number, number];
  time_stop_days: number;
  valid_until: string;
  evidence_snapshot_id: string;
  reasons_ne: string[];
  reason_one_line_ne: string;
  trigger: "pullback" | "breakout";
  confidence_pct: number | null;
  confidence_note_ne: string;
  entry_ref: number;
  ltp: number;
  atr: number | null;
  regime: { name: "bull" | "bear" | "choppy" | "unknown"; note_ne: string };
  evidence: EvidenceSnapshot;
  backtest: PickBacktest | null;
  outcome: PickOutcome;
  risks_ne: string[];
  scenarios: Array<{ kind: "base" | "bull" | "failure"; text_ne: string }>;
  key_levels: Array<{ label_ne: string; price: number | null }>;
  /** Prompt 1.10 §A stage evidence (stored with the pick). Additive: absent on pre-1.10 picks. */
  confirm_stage?: ConfirmEvidence;
};

export type PickBacktest = {
  setupType: string;
  trades: number;
  winRatePct: number | null;
  expectancyPct: number | null;
  profitFactor: number | null;
  maxDrawdownPct: number | null;
  avgHoldDays: number | null;
  hitRateT1Pct: number | null;
  hitRateT2Pct: number | null;
  note_ne: string;
};

export type ScanResult = {
  scan_date: string;
  generated_at: number;
  strategy_version: string;
  regime: {
    name: "bull" | "bear" | "choppy" | "unknown";
    index_close: number | null;
    sma50: number | null;
    sma200: number | null;
    sma200_rising: boolean | null;
    pass: boolean;
    note_ne: string;
  };
  picks: LevelPick[];
  /** Additive Prompt 1.10 §A info: WATCH candidates (2/3 confirm conditions). */
  watch?: Array<{ symbol: string; stage: ConfirmEvidence; reason_ne: string }>;
  skipped: { symbol: string; rule: RuleId; reason_ne: string }[];
  scanned: number;
  data_note_ne: string;
  backtest_summary: {
    trades: number;
    winRatePct: number | null;
    expectancyPct: number | null;
    maxDrawdownPct: number | null;
    benchmark_note_ne: string;
    /** True ONLY for a sufficient sample with negative net expectancy. */
    negative: boolean;
    status: "insufficient" | "validated_positive" | "validated_negative";
    label_ne: string;
  } | null;
  /** How many picks each R5 variation would allow on this scan date. */
  r5_variants?: Array<{ variant: string; picks: number }>;
  /** Prompt 1.10 §A: stage counts of this scan (additive, stored). */
  stage_counts?: { confirmed: number; early: number; watch: number };
};

export type SymbolContext = {
  symbol: string;
  name: string;
  sector: string | null;
  bars: Bar[];
  indexBars: Bar[];
  /** 63-day returns of other stocks in the same sector (real values only). */
  sectorReturns: { short: number[]; long: number[] };
  indexReturn: { short: number | null; long: number | null };
  fundamentals: { eps: number | null; pe: number | null; roe: number | null; sectorPe: number | null } | null;
  events: { bookClosureDate: string | null; seriousNegativeNews: string | null };
  /** Scan date D. The scanner must never read a bar after this date. */
  asOf: string;
  /** Backtest evidence for this exact setup type, computed upstream. */
  backtest: PickBacktest | null;
  status: PickStatus;
};
