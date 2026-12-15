/**
 * Shared types for the Data Collection Agent (step 1).
 *
 * Nothing here touches the database. The agent keeps its own small registry
 * and job state, and reuses the existing writers for market data.
 */

/** How a source is read. `existing` means an older collector already owns it. */
export type SourceMethod = "existing" | "json-api" | "html" | "browser" | "dataset";

/** Which market data the agent should extract from a source. */
export type DatasetKind =
  | "daily-bars"
  | "index-daily"
  | "broker-summary"
  | "floorsheet"
  | "news"
  | "fundamentals";

/** Who runs a source. `existing` sources are never run by the agent. */
export type ManagedBy = "existing" | "agent";

export type Schedule =
  | { kind: "interval"; minutes: number }
  /** Daily at one Kathmandu time, "HH:MM" 24h. */
  | { kind: "daily"; time: string };

export type RateLimit = {
  /** Smallest gap between two runs of this source. */
  minIntervalMs: number;
  /** Hard cap per rolling hour. */
  maxPerHour: number;
};

export type SourceDefinition = {
  id: string;
  name: string;
  url: string;
  enabled: boolean;
  managedBy: ManagedBy;
  method: SourceMethod;
  datasets: DatasetKind[];
  schedule: Schedule;
  rateLimit: RateLimit;
  requiresBrowser: boolean;
  /** Internal field -> source field. Required when auto detection is unsure. */
  mapping?: Record<string, string>;
  /** JSON path of the record array, e.g. "data.content". */
  recordPath?: string;
  /** Which HTML table to read. Default 0. */
  tableIndex?: number;
  /** Wait for this selector before reading a browser-rendered page. */
  waitForSelector?: string;
  /** Permitted next-page navigation (browser or HTML). */
  pagination?: { nextSelector: string; maxPages: number };
  notes?: string;
  createdAt: string;
  updatedAt: string;
};

export type RegistryFile = {
  version: 1;
  updatedAt: string;
  sources: SourceDefinition[];
};

/** One row pulled from a source, before validation. */
export type ExtractedRecord = {
  key: string;
  dataset: DatasetKind;
  values: Record<string, number | string | null>;
  sourceUrl: string;
};

export type ExtractionResult = {
  method: SourceMethod;
  sourceUrl: string;
  fetchedAt: string;
  records: ExtractedRecord[];
  /** First ~500 characters of the raw response, for debugging only. */
  rawSample?: string;
};

export type ValidationIssue = { key: string; issue: string };

export type ValidatedRecords = {
  accepted: ExtractedRecord[];
  rejected: ValidationIssue[];
  duplicates: number;
};

export type JobStatus = "queued" | "running" | "ok" | "failed" | "skipped" | "deferred";

export type JobState = {
  sourceId: string;
  status: JobStatus;
  lastRunAt: number | null;
  lastSuccessAt: number | null;
  nextRunAt: number | null;
  attempts: number;
  consecutiveFailures: number;
  lastError: string | null;
  lastDurationMs: number | null;
  lastRecordCount: number;
  lastWrittenCount: number;
  lastAccepted: number;
  lastRejected: number;
  lastDuplicates: number;
  lastFetched: number;
  /** Latest trade date seen per dataset, for freshness checks. */
  lastDatasetDate: Record<string, string>;
  /** Last source availability seen during a run. */
  availability: { ok: boolean; status: number; latencyMs: number; checkedAt: number } | null;
  lastHash: string | null;
  /** Runs in the last hour, for the rate cap. */
  recentRuns: number[];
};

export type RunOutcome = {
  sourceId: string;
  status: JobStatus;
  startedAt: number;
  durationMs: number;
  fetched: number;
  accepted: number;
  rejected: number;
  duplicates: number;
  written: number;
  changed: boolean;
  deferred?: "market-open" | "rate-limit" | "source-disabled" | "source-exists" | "locked";
  error?: string;
};

export type AgentHealth = {
  ok: boolean;
  checkedAt: string;
  registryOk: boolean;
  registryError: string | null;
  sources: { total: number; enabled: number; managed: number };
  jobs: {
    total: number;
    ok: number;
    failed: number;
    stale: number;
    neverRun: number;
  };
  problems: string[];
};

export type AgentDeps = {
  now: () => number;
  loadRegistry: () => Promise<RegistryFile>;
  extract: (source: SourceDefinition) => Promise<ExtractionResult>;
  /** True during NEPSE session minutes, when live-sync owns the bars. */
  marketOpen: () => boolean;
  write: (source: SourceDefinition, batch: ValidatedRecords, meta: WriteMeta) => Promise<number>;
  log: (row: AgentLogRow) => Promise<void>;
  lease: LeaseApi;
  getState: () => Promise<Record<string, JobState>>;
  saveState: (state: Record<string, JobState>) => Promise<void>;
  /** Best-effort hook after a failed run (self-healing diagnosis). */
  onFailure?: (sourceId: string, error: string) => Promise<unknown>;
  /** Best-effort hook after every finished run (learning memory). */
  onOutcome?: (sourceId: string, outcome: RunOutcome) => Promise<unknown>;
};

export type WriteMeta = {
  sourceId: string;
  method: SourceMethod;
  sourceUrl: string;
  fetchedAt: string;
};

export type AgentLogRow = {
  phase: string;
  status: JobStatus;
  detail: string;
  durationMs: number;
  error?: string | null;
};

export type LeaseApi = {
  acquire: (key: string, owner: string, ttlMs: number) => Promise<boolean>;
  release: (key: string, owner: string) => Promise<void>;
};
