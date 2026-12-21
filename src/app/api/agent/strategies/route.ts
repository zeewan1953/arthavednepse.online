import { agentAuthorized, unauthorized } from "@/lib/agent/http";
import { appendAudit } from "@/lib/agent/healing/audit";
import { reliabilityFor } from "@/lib/agent/healing/reliability";
import { testStrategy } from "@/lib/agent/healing/sandbox";
import {
  activateStrategy,
  activeStrategy,
  approveStrategy,
  disableStrategy,
  proposeStrategy,
  readStore,
  recordTest,
  rejectStrategy,
  rollbackStrategy,
  StrategyError,
  type StrategyConfig,
} from "@/lib/agent/healing/strategies";
import { extractUrl } from "@/lib/agent/extract";
import { loadRegistry } from "@/lib/agent/registry";
import { readState } from "@/lib/agent/state";
import type { NextRequest } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 180;

/** GET /api/agent/strategies?sourceId=... — versions, active strategy, reliability. */
export async function GET(req: NextRequest) {
  if (!agentAuthorized(req)) return unauthorized();
  const sourceId = req.nextUrl.searchParams.get("sourceId") ?? "";
  const reg = await loadRegistry().catch(() => null);
  const states = await readState();
  const now = Date.now();

  if (sourceId) {
    const store = await readStore(sourceId);
    const source = reg?.sources.find((s) => s.id === sourceId);
    return Response.json({
      ok: true,
      sourceId,
      active: await activeStrategy(sourceId),
      strategies: store.strategies,
      reliability: source ? reliabilityFor(source, states[sourceId], now) : null,
    });
  }

  const rows = [];
  for (const source of (reg?.sources ?? []).filter((s) => s.managedBy === "agent")) {
    const store = await readStore(source.id);
    rows.push({
      sourceId: source.id,
      name: source.name,
      active: store.strategies.find((s) => s.id === store.activeId) ?? null,
      counts: {
        proposed: store.strategies.filter((s) => s.status === "proposed").length,
        approved: store.strategies.filter((s) => s.status === "approved").length,
        rejected: store.strategies.filter((s) => s.status === "rejected").length,
        failed: store.strategies.filter((s) => s.status === "failed").length,
      },
      reliability: reliabilityFor(source, states[source.id], now),
    });
  }
  return Response.json({ ok: true, sources: rows });
}

/**
 * POST /api/agent/strategies
 * Body: { action, sourceId, strategyId?, config?, reason? }
 * Actions: propose | test | approve | reject | disable | activate | rollback
 */
export async function POST(req: NextRequest) {
  if (!agentAuthorized(req)) return unauthorized();
  const body = await req.json().catch(() => ({}));
  const action = String(body?.action ?? "");
  const sourceId = String(body?.sourceId ?? "");
  const strategyId = body?.strategyId ? String(body.strategyId) : "";
  if (!sourceId) return Response.json({ ok: false, error: "sourceId is required" }, { status: 400 });

  const reg = await loadRegistry().catch(() => null);
  const source = reg?.sources.find((s) => s.id === sourceId);
  if (!source) return Response.json({ ok: false, error: `source "${sourceId}" not found` }, { status: 404 });
  if (source.managedBy !== "agent") {
    return Response.json({ ok: false, error: "this source belongs to an existing collector" }, { status: 409 });
  }

  const at = new Date().toISOString();
  try {
    switch (action) {
      case "propose": {
        const strategy = await proposeStrategy({
          sourceId,
          config: body?.config as StrategyConfig,
          reason: String(body?.reason ?? "administrator proposal"),
          diagnosis: "manual",
          createdBy: "admin",
        });
        await appendAudit({ at, actor: "admin", action: "proposal", sourceId, detail: `proposed ${strategy.id}`, meta: { config: strategy.config } });
        return Response.json({ ok: true, strategy }, { status: 201 });
      }
      case "test": {
        if (!strategyId) return Response.json({ ok: false, error: "strategyId is required" }, { status: 400 });
        const store = await readStore(sourceId);
        const strategy = store.strategies.find((s) => s.id === strategyId);
        if (!strategy) return Response.json({ ok: false, error: "strategy not found" }, { status: 404 });
        const test = await testStrategy(source, strategy.config, {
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
        const saved = await recordTest(sourceId, strategyId, test);
        await appendAudit({
          at,
          actor: "admin",
          action: "sandbox",
          sourceId,
          detail: `${strategyId}: ${test.passed ? "passed" : "failed"} (${test.accepted} accepted, ${test.rejected} rejected)`,
          meta: { test },
        });
        return Response.json({ ok: true, strategy: saved, test });
      }
      case "approve": {
        const strategy = await approveStrategy(sourceId, strategyId);
        await appendAudit({ at, actor: "admin", action: "approval", sourceId, detail: `approved ${strategyId}` });
        return Response.json({ ok: true, strategy });
      }
      case "reject": {
        const strategy = await rejectStrategy(sourceId, strategyId, String(body?.note ?? ""));
        await appendAudit({ at, actor: "admin", action: "rejection", sourceId, detail: `rejected ${strategyId}` });
        return Response.json({ ok: true, strategy });
      }
      case "disable": {
        const strategy = await disableStrategy(sourceId, strategyId);
        await appendAudit({ at, actor: "admin", action: "disable", sourceId, detail: `disabled ${strategyId}` });
        return Response.json({ ok: true, strategy });
      }
      case "activate": {
        const strategy = await activateStrategy(sourceId, strategyId);
        await appendAudit({ at, actor: "admin", action: "activation", sourceId, detail: `activated ${strategyId}` });
        return Response.json({ ok: true, strategy });
      }
      case "rollback": {
        if (!strategyId) return Response.json({ ok: false, error: "strategyId is required" }, { status: 400 });
        const result = await rollbackStrategy(sourceId, strategyId);
        await appendAudit({
          at,
          actor: "admin",
          action: "rollback",
          sourceId,
          detail: `rolled back ${strategyId} to ${result.restored?.id ?? "none"}`,
        });
        return Response.json({ ok: true, ...result });
      }
      default:
        return Response.json({ ok: false, error: "unknown action" }, { status: 400 });
    }
  } catch (e) {
    const status = e instanceof StrategyError ? 400 : 500;
    return Response.json({ ok: false, error: (e as Error)?.message ?? "strategy action failed" }, { status });
  }
}
