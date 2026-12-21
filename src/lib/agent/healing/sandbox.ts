/**
 * Sandbox test for a proposed strategy (step 5).
 *
 * The test runs the normal extractor with the proposed config, in dry-run
 * mode, and validates the output with the same gate as production. It never
 * writes market data and never changes the registry.
 */

import type { ExtractionResult, SourceDefinition } from "../types";
import { validateBatch } from "../validate";
import type { StrategyConfig, StrategyTest } from "./strategies";

export type SandboxDeps = {
  /** Extract with the given source config. Default: the real extractor. */
  extract: (source: SourceDefinition) => Promise<ExtractionResult>;
  now?: () => number;
};

export async function testStrategy(
  source: SourceDefinition,
  config: StrategyConfig,
  deps: SandboxDeps,
): Promise<StrategyTest> {
  const now = deps.now?.() ?? Date.now();
  const checkedAt = new Date(now).toISOString();
  // Same merge rule as strategies.mergeStrategyConfig and the heal.ts wiring:
  // an explicit null recordPath in the config clears the source path so the
  // extractor finds the record array on its own. (Audit fix D.)
  const merged: SourceDefinition = {
    ...source,
    mapping: config.mapping ?? source.mapping,
    tableIndex: config.tableIndex ?? source.tableIndex,
    recordPath: config.recordPath === null ? undefined : config.recordPath ?? source.recordPath,
    waitForSelector: config.waitForSelector ?? source.waitForSelector,
    pagination: config.pagination ?? source.pagination,
  };

  try {
    const extraction = await deps.extract(merged);
    const batch = validateBatch(extraction.records, now);
    const accepted = batch.accepted.length;
    const rejected = batch.rejected.length;
    // A pass needs real accepted rows and no majority of bad rows.
    const passed = accepted > 0 && rejected <= accepted;
    return {
      passed,
      checkedAt,
      records: extraction.records.length,
      accepted,
      rejected,
      error: passed ? undefined : accepted === 0 ? "no row passed validation" : "too many rows failed validation",
    };
  } catch (e) {
    return {
      passed: false,
      checkedAt,
      records: 0,
      accepted: 0,
      rejected: 0,
      error: (e as Error)?.message ?? "sandbox extraction failed",
    };
  }
}
