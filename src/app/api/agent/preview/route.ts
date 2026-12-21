import { extractUrl, type ExtractRequest } from "@/lib/agent/extract";
import { agentAuthorized, unauthorized } from "@/lib/agent/http";
import { loadRegistry } from "@/lib/agent/registry";
import type { DatasetKind, SourceMethod } from "@/lib/agent/types";
import { validateBatch } from "@/lib/agent/validate";
import type { NextRequest } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const SAMPLE = 20;

/**
 * POST /api/agent/preview
 *
 * Dry run only: fetch, classify, extract and validate. Nothing is written and
 * no registry entry changes. Body:
 *   { sourceId } or { url, mapping?, recordPath?, tableIndex?, dataset?, method? }
 */
export async function POST(req: NextRequest) {
  if (!agentAuthorized(req)) return unauthorized();
  const body = await req.json().catch(() => ({}));

  let request: ExtractRequest | null = null;
  let sourceId: string | null = null;

  if (body?.sourceId) {
    sourceId = String(body.sourceId);
    const reg = await loadRegistry();
    const source = reg.sources.find((s) => s.id === sourceId);
    if (!source) return Response.json({ ok: false, error: `source "${sourceId}" not found` }, { status: 404 });
    if (source.managedBy === "existing") {
      return Response.json(
        { ok: false, error: "this source belongs to an existing collector; the agent does not run it" },
        { status: 409 },
      );
    }
    request = {
      url: source.url,
      method: source.method,
      mapping: source.mapping,
      recordPath: source.recordPath,
      tableIndex: source.tableIndex,
      dataset: source.datasets[0],
      waitForSelector: source.waitForSelector,
      pagination: source.pagination,
    };
  } else if (body?.url) {
    request = {
      url: String(body.url),
      method: body.method ? (String(body.method) as SourceMethod) : undefined,
      mapping: body.mapping && typeof body.mapping === "object" ? (body.mapping as Record<string, string>) : undefined,
      recordPath: body.recordPath ? String(body.recordPath) : undefined,
      tableIndex: body.tableIndex == null ? undefined : Number(body.tableIndex),
      dataset: body.dataset ? (String(body.dataset) as DatasetKind) : undefined,
      waitForSelector: body.waitForSelector ? String(body.waitForSelector) : undefined,
      pagination:
        body.pagination && typeof body.pagination === "object"
          ? { nextSelector: String(body.pagination.nextSelector ?? ""), maxPages: Number(body.pagination.maxPages ?? 2) }
          : undefined,
      allowBrowser: body.allowBrowser === false ? false : undefined,
    };
  }

  if (!request) return Response.json({ ok: false, error: "send sourceId or url" }, { status: 400 });

  const outcome = await extractUrl(request);
  const batch = validateBatch(outcome.records);

  return Response.json({
    ok: outcome.ok,
    dryRun: true,
    wrote: 0,
    sourceId,
    url: outcome.url,
    method: outcome.method,
    error: outcome.error ?? null,
    errorKind: outcome.errorKind ?? null,
    classification: {
      kind: outcome.classification.kind,
      datasets: outcome.classification.datasets,
      confidence: outcome.classification.confidence,
      needsMapping: outcome.classification.needsMapping,
      httpStatus: outcome.classification.status,
      contentType: outcome.classification.contentType,
      recordPath: outcome.classification.json?.recordPath ?? null,
      fields: outcome.classification.json?.fields ?? [],
      rendered: outcome.method === "browser",
      tables: outcome.classification.tables.map((t) => ({ index: t.index, headers: t.headers, rowCount: t.rowCount })),
      notes: outcome.classification.notes,
    },
    mapping: outcome.mapping,
    counts: {
      extracted: outcome.records.length,
      accepted: batch.accepted.length,
      rejected: batch.rejected.length,
      duplicates: batch.duplicates,
    },
    sample: batch.accepted.slice(0, SAMPLE),
    rejected: batch.rejected.slice(0, SAMPLE),
    provenance: [...new Set(outcome.records.map((r) => r.sourceUrl))],
    fetchedAt: outcome.extraction.fetchedAt,
    notes: outcome.notes,
  });
}
