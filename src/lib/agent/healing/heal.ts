/**
 * Self-healing orchestrator (step 5).
 *
 * On a failed extraction it:
 *  1. writes an audit entry,
 *  2. classifies the failure,
 *  3. proposes only bounded, testable config changes,
 *  4. tests each proposal in the sandbox,
 *  5. stores a passed proposal as "proposed" (never active),
 *  6. rolls back an active strategy that keeps failing,
 *  7. notifies the administrator.
 *
 * It never edits code, never approves its own proposal, never fills missing
 * values and never touches an access restriction.
 */

import { notifyFailure } from "../notify";
import type { SourceDefinition } from "../types";
import { appendAudit } from "./audit";
import { diagnoseFailure, type Diagnosis } from "./diagnose";
import { testStrategy } from "./sandbox";
import {
  activeStrategy,
  proposeStrategy,
  recordStrategyFailure,
  rollbackStrategy,
  type Strategy,
  type StrategyConfig,
  type StrategyTest,
} from "./strategies";

export type HealingDeps = {
  now: () => number;
  strategiesDir?: string;
  auditDir?: string;
  test: (source: SourceDefinition, config: StrategyConfig) => Promise<StrategyTest>;
  notify?: (message: string) => Promise<boolean>;
};

export type HealingResult = {
  diagnosis: Diagnosis;
  proposals: Strategy[];
  rolledBack: Strategy | null;
  notified: boolean;
  notes: string[];
};

function candidates(source: SourceDefinition, diagnosis: Diagnosis): StrategyConfig[] {
  const out: StrategyConfig[] = [];
  for (const action of diagnosis.actions) {
    if (action.kind === "table-index") {
      out.push({ tableIndex: action.value, mapping: source.mapping, recordPath: source.recordPath });
    }
    if (action.kind === "record-path") {
      out.push({ recordPath: null, mapping: source.mapping, tableIndex: source.tableIndex });
    }
  }
  return out.slice(0, 2);
}

export async function handleExtractionFailure(
  source: SourceDefinition,
  error: string,
  errorKind: string | undefined,
  deps: HealingDeps,
): Promise<HealingResult> {
  const now = deps.now();
  const at = new Date(now).toISOString();
  const notes: string[] = [];
  const diagnosis = diagnoseFailure({ error, errorKind, source });

  await appendAudit(
    { at, actor: "agent", action: "failure", sourceId: source.id, detail: error, meta: { errorKind: errorKind ?? null } },
    deps.auditDir,
  );
  await appendAudit(
    {
      at,
      actor: "agent",
      action: "diagnosis",
      sourceId: source.id,
      detail: `${diagnosis.category}: ${diagnosis.reason}`,
      meta: { healable: diagnosis.healable, evidence: diagnosis.evidence },
    },
    deps.auditDir,
  );

  // Rollback first: a strategy that keeps failing must not stay active.
  let rolledBack: Strategy | null = null;
  const active = await activeStrategy(source.id, deps.strategiesDir);
  if (active) {
    const failures = await recordStrategyFailure(source.id, active.id, deps.strategiesDir);
    if (failures >= 2) {
      const result = await rollbackStrategy(source.id, active.id, deps.strategiesDir);
      rolledBack = result.restored;
      await appendAudit(
        {
          at,
          actor: "agent",
          action: "rollback",
          sourceId: source.id,
          detail: result.restored
            ? `strategy ${active.id} failed ${failures} times; restored ${result.restored.id}`
            : `strategy ${active.id} failed ${failures} times; no known-good strategy to restore`,
          meta: { failed: active.id, restored: result.restored?.id ?? null },
        },
        deps.auditDir,
      );
      notes.push(result.restored ? `rolled back to ${result.restored.id}` : "active strategy disabled; nothing to restore");
    }
  }

  let notified = false;
  const notify = async (message: string): Promise<void> => {
    if (!deps.notify) return;
    notified = (await deps.notify(message).catch(() => false)) || notified;
  };

  if (!diagnosis.healable) {
    await appendAudit(
      { at, actor: "agent", action: "no-action", sourceId: source.id, detail: diagnosis.reason, meta: { category: diagnosis.category } },
      deps.auditDir,
    );
    await notify(`[${source.id}] ${diagnosis.category}: ${diagnosis.reason}. ${diagnosis.suggestions[0] ?? ""}`);
    return { diagnosis, proposals: [], rolledBack, notified, notes };
  }

  const proposals: Strategy[] = [];
  for (const config of candidates(source, diagnosis)) {
    const test = await deps.test(source, config);
    await appendAudit(
      {
        at: new Date(deps.now()).toISOString(),
        actor: "agent",
        action: "sandbox",
        sourceId: source.id,
        detail: test.passed
          ? `candidate passed: ${test.accepted} accepted, ${test.rejected} rejected`
          : `candidate failed: ${test.error ?? "unknown"}`,
        meta: { config, test },
      },
      deps.auditDir,
    );
    if (!test.passed) {
      notes.push(`candidate rejected by sandbox: ${test.error ?? "no rows"}`);
      continue;
    }
    const proposed = await proposeStrategy(
      {
        sourceId: source.id,
        config,
        reason: diagnosis.reason,
        diagnosis: diagnosis.category,
        createdBy: "agent",
      },
      deps.strategiesDir,
    );
    const strategy = await proposeTest(source.id, proposed.id, test, deps);
    proposals.push(strategy);
    await appendAudit(
      {
        at: new Date(deps.now()).toISOString(),
        actor: "agent",
        action: "proposal",
        sourceId: source.id,
        detail: `proposed ${strategy.id} (${diagnosis.category}); waiting for administrator approval`,
        meta: { config, strategyId: strategy.id },
      },
      deps.auditDir,
    );
  }

  if (!proposals.length) {
    await appendAudit(
      {
        at: new Date(deps.now()).toISOString(),
        actor: "agent",
        action: "no-action",
        sourceId: source.id,
        detail: "no candidate passed the sandbox; administrator action needed",
        meta: { category: diagnosis.category },
      },
      deps.auditDir,
    );
  }

  await notify(
    proposals.length
      ? `[${source.id}] ${diagnosis.category}: ${proposals.length} strategy proposal(s) ready for review (${proposals.map((p) => p.id).join(", ")})`
      : `[${source.id}] ${diagnosis.category}: no automatic fix passed the sandbox. ${diagnosis.suggestions[0] ?? ""}`,
  );

  return { diagnosis, proposals, rolledBack, notified, notes };
}

/** Store the sandbox result on the new proposal. */
async function proposeTest(sourceId: string, strategyId: string, test: StrategyTest, deps: HealingDeps): Promise<Strategy> {
  const { recordTest } = await import("./strategies");
  return recordTest(sourceId, strategyId, test, deps.strategiesDir);
}

/**
 * Real wiring used by the agent: load the source, test with the real
 * extractor (dry run), notify through the configured webhook.
 */
export async function onExtractionFailure(
  sourceId: string,
  error: string,
  errorKind?: string,
): Promise<HealingResult | null> {
  const [{ loadRegistry }, { extractUrl }, { notifyFailure: send }] = await Promise.all([
    import("../registry"),
    import("../extract"),
    import("../notify"),
  ]);
  const reg = await loadRegistry().catch(() => null);
  const source = reg?.sources.find((s) => s.id === sourceId);
  if (!source) return null;

  return handleExtractionFailure(source, error, errorKind, {
    now: () => Date.now(),
    test: async (src, config) => {
      const merged = {
        ...src,
        mapping: config.mapping ?? src.mapping,
        tableIndex: config.tableIndex ?? src.tableIndex,
        recordPath: config.recordPath === null ? undefined : config.recordPath ?? src.recordPath,
        waitForSelector: config.waitForSelector ?? src.waitForSelector,
        pagination: config.pagination ?? src.pagination,
      };
      return testStrategy(merged, config, {
        extract: async (s) => {
          const out = await extractUrl({
            url: s.url,
            method: s.method,
            mapping: s.mapping,
            recordPath: s.recordPath,
            tableIndex: s.tableIndex,
            dataset: s.datasets[0],
            waitForSelector: s.waitForSelector,
            pagination: s.pagination,
          });
          if (!out.ok) throw new Error(out.error ?? "extraction failed");
          return out.extraction;
        },
      });
    },
    notify: async (message) => {
      const result = await send(
        {
          kind: "agent-tick",
          ok: false,
          failed: [sourceId],
          stale: [],
          summary: message,
          at: new Date().toISOString(),
        },
        { webhookUrl: process.env.AGENT_NOTIFY_WEBHOOK, minFailures: 1 },
      );
      return result.sent;
    },
  });
}
