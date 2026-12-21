// ATHARV INTELLIGENCE — standardized market data types (Phase 1).
// All data here comes from real sources only; missing data stays null/undefined.

export type AtharvSource = "nepse" | "merolagani" | "database" | "unknown";

export type AtharvStockQuote = {
  symbol: string;
  name?: string;
  open?: number;
  high?: number;
  low?: number;
  close?: number;          // LTP / close
  volume?: number;
  turnover?: number;
  change?: number;
  changePct?: number;
  previousClose?: number;
  source: AtharvSource;
  timestamp: number;       // epoch ms when fetched
};

export type AtharvIndexQuote = {
  name: string;
  open?: number;
  high?: number;
  low?: number;
  close?: number;
  change?: number;
  changePct?: number;
  volume?: number;
  source: AtharvSource;
  timestamp: number;
};

export type AtharvMarketSnapshot = {
  id?: string;
  generatedAt: number;
  nepse?: AtharvIndexQuote;
  subIndices?: AtharvIndexQuote[];
  stocks?: AtharvStockQuote[];
  quality: AtharvDataQuality;
  warnings: string[];
};

export type AtharvDataQuality = {
  total: number;
  valid: number;
  missing: number;
  invalid: number;
  stale: boolean;
  sourceReliability: number; // 0..1
  checkedAt: number;
};

export type AtharvValidationIssue = {
  kind: "duplicate" | "missing" | "invalid_price" | "bad_timestamp" | "stale" | "unreliable_source";
  field?: string;
  symbol?: string;
  message: string;
};

export type AtharvValidationResult = {
  ok: boolean;
  issues: AtharvValidationIssue[];
  checkedAt: number;
};

export type AtharvSkillStatus = "enabled" | "disabled" | "error";

export type AtharvSkill = {
  id: string;
  name: string;
  version: string;
  description?: string;
  input: string;          // description of expected input
  output: string;         // description of produced output
  enabled: boolean;
  status: AtharvSkillStatus;
  error?: string;
  lastRun?: number;
};

export type AtharvSkillResult<T = unknown> = {
  skillId: string;
  ok: boolean;
  output?: T;
  error?: string;
  ranAt: number;
};
