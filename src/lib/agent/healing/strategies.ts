/**
 * Extraction strategy store (step 5).
 *
 * A strategy is a small, explicit extraction config (mapping, table index,
 * record path, wait selector, pagination) with a version, a test result and a
 * status. It is stored as JSON per source — no schema change.
 *
 * Safety rules enforced here:
 *  - a strategy can be activated only after a passed sandbox test AND approval;
 *  - the agent can propose, never approve;
 *  - rollback restores the newest known-good approved strategy.
 */

import fs from "node:fs/promises";
import path from "node:path";

import type { SourceDefinition } from "../types";

export type StrategyConfig = {
  mapping?: Record<string, string>;
  tableIndex?: number;
  /** null means "let the extractor find the record array again". */
  recordPath?: string | null;
  waitForSelector?: string;
  pagination?: { nextSelector: string; maxPages: number };
};

export type StrategyStatus = "proposed" | "approved" | "active" | "rejected" | "disabled" | "failed";

export type StrategyTest = {
  passed: boolean;
  checkedAt: string;
  records: number;
  accepted: number;
  rejected: number;
  error?: string;
};

export type Strategy = {
  id: string;
  sourceId: string;
  version: number;
  status: StrategyStatus;
  config: StrategyConfig;
  reason: string;
  diagnosis: string;
  createdBy: "agent" | "admin";
  createdAt: string;
  updatedAt: string;
  approvedAt?: string;
  activatedAt?: string;
  test?: StrategyTest;
  failures: number;
  notes: string[];
};

export type StrategyStore = {
  sourceId: string;
  updatedAt: string;
  activeId: string | null;
  strategies: Strategy[];
};

export class StrategyError extends Error {}

export function strategiesDir(custom?: string): string {
  if (custom) return custom;
  const base = process.env.VERCEL === "1" ? "/tmp/agent" : path.join(process.cwd(), "data", "agent");
  return path.join(base, "strategies");
}

function storeFile(sourceId: string, dir = strategiesDir()): string {
  return path.join(dir, `${sourceId}.json`);
}

export async function readStore(sourceId: string, dir = strategiesDir()): Promise<StrategyStore> {
  try {
    const text = await fs.readFile(storeFile(sourceId, dir), "utf-8");
    const parsed = JSON.parse(text) as StrategyStore;
    return {
      sourceId,
      updatedAt: String(parsed.updatedAt ?? ""),
      activeId: parsed.activeId ?? null,
      strategies: Array.isArray(parsed.strategies) ? parsed.strategies : [],
    };
  } catch {
    return { sourceId, updatedAt: "", activeId: null, strategies: [] };
  }
}

async function writeStore(store: StrategyStore, dir = strategiesDir()): Promise<void> {
  const file = storeFile(store.sourceId, dir);
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify({ ...store, updatedAt: new Date().toISOString() }, null, 2), "utf-8");
  await fs.rename(tmp, file);
}

const ALLOWED_KEYS = new Set(["mapping", "tableIndex", "recordPath", "waitForSelector", "pagination"]);

/** Reject unknown keys and wrong types. No silent cleaning. */
export function validateConfig(config: unknown): StrategyConfig {
  if (!config || typeof config !== "object" || Array.isArray(config)) throw new StrategyError("config must be an object");
  const raw = config as Record<string, unknown>;
  for (const key of Object.keys(raw)) {
    if (!ALLOWED_KEYS.has(key)) throw new StrategyError(`unknown config key "${key}"`);
  }
  const out: StrategyConfig = {};
  if (raw.mapping != null) {
    if (typeof raw.mapping !== "object" || Array.isArray(raw.mapping)) throw new StrategyError("mapping must be an object");
    const mapping: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw.mapping as Record<string, unknown>)) {
      if (typeof v !== "string" || !v.trim()) throw new StrategyError(`mapping.${k} must be a field name`);
      mapping[k] = v.trim();
    }
    out.mapping = mapping;
  }
  if (raw.tableIndex != null) {
    const n = Number(raw.tableIndex);
    if (!Number.isInteger(n) || n < 0 || n > 9) throw new StrategyError("tableIndex must be a whole number 0-9");
    out.tableIndex = n;
  }
  if (raw.recordPath === null) {
    out.recordPath = null;
  } else if (raw.recordPath != null) {
    const s = String(raw.recordPath).trim();
    if (!s) throw new StrategyError("recordPath must not be empty");
    out.recordPath = s;
  }
  if (raw.waitForSelector != null) {
    const s = String(raw.waitForSelector).trim();
    if (!s) throw new StrategyError("waitForSelector must not be empty");
    out.waitForSelector = s;
  }
  if (raw.pagination != null) {
    const p = raw.pagination as Record<string, unknown>;
    const nextSelector = String(p?.nextSelector ?? "").trim();
    const maxPages = Number(p?.maxPages ?? 2);
    if (!nextSelector) throw new StrategyError("pagination.nextSelector is required");
    if (!Number.isInteger(maxPages) || maxPages < 2 || maxPages > 10) throw new StrategyError("pagination.maxPages must be 2-10");
    out.pagination = { nextSelector, maxPages };
  }
  if (!Object.keys(out).length) throw new StrategyError("config must change at least one setting");
  return out;
}

export async function proposeStrategy(
  input: {
    sourceId: string;
    config: StrategyConfig;
    reason: string;
    diagnosis: string;
    createdBy: "agent" | "admin";
  },
  dir = strategiesDir(),
): Promise<Strategy> {
  const config = validateConfig(input.config);
  const store = await readStore(input.sourceId, dir);
  const version = store.strategies.reduce((max, s) => Math.max(max, s.version), 0) + 1;
  const now = new Date().toISOString();
  const strategy: Strategy = {
    id: `v${version}-${Math.random().toString(36).slice(2, 8)}`,
    sourceId: input.sourceId,
    version,
    status: "proposed",
    config,
    reason: input.reason,
    diagnosis: input.diagnosis,
    createdBy: input.createdBy,
    createdAt: now,
    updatedAt: now,
    failures: 0,
    notes: [],
  };
  store.strategies.push(strategy);
  await writeStore(store, dir);
  return strategy;
}

function find(store: StrategyStore, id: string): Strategy {
  const found = store.strategies.find((s) => s.id === id);
  if (!found) throw new StrategyError(`strategy "${id}" not found`);
  return found;
}

export async function recordTest(sourceId: string, id: string, test: StrategyTest, dir = strategiesDir()): Promise<Strategy> {
  const store = await readStore(sourceId, dir);
  const strategy = find(store, id);
  strategy.test = test;
  strategy.updatedAt = new Date().toISOString();
  await writeStore(store, dir);
  return strategy;
}

/** Approval needs a passed sandbox test. */
export async function approveStrategy(sourceId: string, id: string, dir = strategiesDir()): Promise<Strategy> {
  const store = await readStore(sourceId, dir);
  const strategy = find(store, id);
  if (!strategy.test?.passed) throw new StrategyError("cannot approve a strategy that has not passed the sandbox test");
  if (strategy.status === "rejected" || strategy.status === "disabled") {
    throw new StrategyError(`cannot approve a ${strategy.status} strategy`);
  }
  strategy.status = "approved";
  strategy.approvedAt = new Date().toISOString();
  strategy.updatedAt = strategy.approvedAt;
  await writeStore(store, dir);
  return strategy;
}

export async function rejectStrategy(sourceId: string, id: string, note = "", dir = strategiesDir()): Promise<Strategy> {
  const store = await readStore(sourceId, dir);
  const strategy = find(store, id);
  strategy.status = "rejected";
  strategy.updatedAt = new Date().toISOString();
  if (note) strategy.notes.push(note);
  if (store.activeId === id) store.activeId = null;
  await writeStore(store, dir);
  return strategy;
}

export async function disableStrategy(sourceId: string, id: string, dir = strategiesDir()): Promise<Strategy> {
  const store = await readStore(sourceId, dir);
  const strategy = find(store, id);
  strategy.status = "disabled";
  strategy.updatedAt = new Date().toISOString();
  if (store.activeId === id) store.activeId = null;
  await writeStore(store, dir);
  return strategy;
}

/** Activation needs approval and a passed test. The old active one stays approved. */
export async function activateStrategy(sourceId: string, id: string, dir = strategiesDir()): Promise<Strategy> {
  const store = await readStore(sourceId, dir);
  const strategy = find(store, id);
  if (strategy.status !== "approved") throw new StrategyError("only an approved strategy can be activated");
  if (!strategy.test?.passed) throw new StrategyError("cannot activate a strategy without a passed test");

  const previous = store.strategies.find((s) => s.id === store.activeId);
  if (previous && previous.id !== id) {
    previous.status = "approved";
    previous.notes.push(`replaced by ${strategy.id}`);
    previous.updatedAt = new Date().toISOString();
  }
  strategy.status = "active";
  strategy.activatedAt = new Date().toISOString();
  strategy.updatedAt = strategy.activatedAt;
  store.activeId = strategy.id;
  await writeStore(store, dir);
  return strategy;
}

export async function recordStrategyFailure(sourceId: string, id: string, dir = strategiesDir()): Promise<number> {
  const store = await readStore(sourceId, dir);
  const strategy = find(store, id);
  strategy.failures += 1;
  strategy.updatedAt = new Date().toISOString();
  await writeStore(store, dir);
  return strategy.failures;
}

/**
 * Roll back to the newest known-good strategy (approved or active, passed
 * test, not the failed one). Returns null when there is nothing to restore.
 */
export async function rollbackStrategy(
  sourceId: string,
  failedId: string,
  dir = strategiesDir(),
): Promise<{ restored: Strategy | null; failed: Strategy }> {
  const store = await readStore(sourceId, dir);
  const failed = find(store, failedId);
  failed.status = "failed";
  failed.updatedAt = new Date().toISOString();

  const candidate = store.strategies
    .filter((s) => s.id !== failedId && (s.status === "approved" || s.status === "active") && s.test?.passed)
    .sort((a, b) => b.version - a.version)[0];

  if (candidate) {
    candidate.status = "active";
    candidate.activatedAt = new Date().toISOString();
    candidate.updatedAt = candidate.activatedAt;
    candidate.notes.push(`restored after ${failed.id} failed`);
    store.activeId = candidate.id;
  } else {
    store.activeId = null;
  }
  await writeStore(store, dir);
  return { restored: candidate ?? null, failed };
}

export async function activeStrategy(sourceId: string, dir = strategiesDir()): Promise<Strategy | null> {
  const store = await readStore(sourceId, dir);
  if (!store.activeId) return null;
  return store.strategies.find((s) => s.id === store.activeId) ?? null;
}

/** Config to merge into extraction. Null when nothing is active. */
export async function activeConfig(sourceId: string, dir = strategiesDir()): Promise<StrategyConfig | null> {
  const strategy = await activeStrategy(sourceId, dir);
  return strategy ? strategy.config : null;
}

/** Source with the active strategy applied. The registry itself is untouched. */
export function mergeStrategyConfig(source: SourceDefinition, config: StrategyConfig | null): SourceDefinition {
  if (!config) return source;
  return {
    ...source,
    mapping: config.mapping ?? source.mapping,
    tableIndex: config.tableIndex ?? source.tableIndex,
    recordPath: config.recordPath === null ? undefined : config.recordPath ?? source.recordPath,
    waitForSelector: config.waitForSelector ?? source.waitForSelector,
    pagination: config.pagination ?? source.pagination,
  };
}
