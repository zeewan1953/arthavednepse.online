/**
 * Central intelligence controller (step 7, phase 3).
 *
 * One request in -> only the needed sources run, in parallel, with a timeout
 * per source, bounded concurrency, identical-request de-duplication and
 * cancellation. Results are verified field by field. Only verified rows may
 * reach a canonical writer, and only when writes are explicitly allowed.
 */

import fs from "node:fs/promises";
import path from "node:path";

import { DATASETS, pathAllowed, sourcesFor, sourceById, type DatasetId, type IntelSource } from "./datasets";
import { canonicalOnly, verifyBatch, type CandidateRecord, type VerifiedRecord } from "./verify";
import { fetchIntelSource } from "./sources";

export type DataRequest = {
  dataset: DatasetId;
  symbol?: string;
  timeframe?: string;
  from?: string;
  to?: string;
};

export type SourceRun = {
  sourceId: string;
  ok: boolean;
  skipped?: string;
  error?: string;
  candidates: number;
  durationMs: number;
};

export type ControllerResult = {
  requestId: string;
  dataset: DatasetId;
  status: "verified" | "conflict" | "incomplete" | "no-data" | "blocked";
  sources: SourceRun[];
  records: VerifiedRecord[];
  canonical: VerifiedRecord[];
  written: number;
  cached: boolean;
  durationMs: number;
  notes: string[];
};

export type ControllerDeps = {
  now: () => number;
  /** Real source adapter. Must return normalized candidates, never invented rows.
   *  Optional: the registered real adapters in ./sources are used by default. */
  fetchSource?: (sourceId: string, req: DataRequest, signal: AbortSignal) => Promise<CandidateRecord[]>;
  /** How sources are reached. Defaults to the capability matrix. */
  sources?: IntelSource[];
  timeoutMs?: number;
  concurrency?: number;
  rawDir?: string;
  maxRawRows?: number;
  /** Canonical writer: the existing DB writer. Never called unless allowed. */
  writeCanonical?: (records: VerifiedRecord[]) => Promise<number>;
  allowWrites?: boolean;
  envAllowWrites?: string;
};

const inFlight = new Map<string, Promise<ControllerResult>>();

function requestKey(req: DataRequest): string {
  return [req.dataset, req.symbol ?? "*", req.timeframe ?? "-", req.from ?? "", req.to ?? ""].join("|");
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
  return out;
}

function rawFile(dir: string, sourceId: string): string {
  return path.join(dir, `${sourceId}.jsonl`);
}

/** Keep raw observations for audit. Bounded: newest N rows only. */
export async function appendRaw(
  candidates: CandidateRecord[],
  sourceId: string,
  dir: string,
  maxRows = 500,
): Promise<void> {
  if (!candidates.length) return;
  await fs.mkdir(dir, { recursive: true });
  const file = rawFile(dir, sourceId);
  const lines = candidates.map((c) => JSON.stringify(c));
  await fs.appendFile(file, `${lines.join("\n")}\n`, "utf-8");
  const text = await fs.readFile(file, "utf-8");
  const all = text.trim().split("\n").filter(Boolean);
  if (all.length > maxRows * 2) {
    await fs.writeFile(file, `${all.slice(-maxRows).join("\n")}\n`, "utf-8");
  }
}

export async function readRaw(sourceId: string, dir: string, limit = 100): Promise<CandidateRecord[]> {
  try {
    const text = await fs.readFile(rawFile(dir, sourceId), "utf-8");
    return text.trim().split("\n").filter(Boolean).slice(-limit).map((l) => JSON.parse(l) as CandidateRecord);
  } catch {
    return [];
  }
}

export function rawDirDefault(): string {
  const base = process.env.VERCEL === "1" ? "/tmp/agent" : path.join(process.cwd(), "data", "agent");
  return path.join(base, "intel", "raw");
}

export async function runRequest(
  req: DataRequest,
  deps: ControllerDeps,
  signal?: AbortSignal,
): Promise<ControllerResult> {
  const key = requestKey(req);
  const running = inFlight.get(key);
  if (running) {
    const result = await running;
    return { ...result, cached: true };
  }
  const promise = execute(req, deps, signal);
  inFlight.set(key, promise);
  try {
    return await promise;
  } finally {
    inFlight.delete(key);
  }
}

async function execute(req: DataRequest, deps: ControllerDeps, callerSignal?: AbortSignal): Promise<ControllerResult> {
  const started = deps.now();
  const notes: string[] = [];
  const spec = DATASETS[req.dataset];
  if (!spec) {
    return {
      requestId: `${req.dataset}-${started}`,
      dataset: req.dataset,
      status: "blocked",
      sources: [],
      records: [],
      canonical: [],
      written: 0,
      cached: false,
      durationMs: 0,
      notes: ["unknown dataset"],
    };
  }

  const pool = deps.sources ?? sourcesFor(req.dataset);
  const usable = pool.filter((s) => s.gives.some((g) => g.dataset === req.dataset) && pathAllowed(s, "/"));
  if (usable.length !== pool.length) {
    notes.push(`${pool.length - usable.length} source(s) skipped by the access policy`);
  }

  const timeoutMs = deps.timeoutMs ?? 8000;
  const runs = await mapLimit(usable, deps.concurrency ?? 3, async (source): Promise<{ run: SourceRun; candidates: CandidateRecord[] }> => {
    const t0 = deps.now();
    const controller = new AbortController();
    const onAbort = () => controller.abort();
    callerSignal?.addEventListener("abort", onAbort, { once: true });
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      // Race the adapter so a slow source cannot hold the request past the
      // timeout, even when the adapter ignores the abort signal.
      const candidates = await Promise.race([
        (deps.fetchSource ?? fetchIntelSource)(source.id, req, controller.signal),
        new Promise<never>((_, reject) => {
          controller.signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
        }),
      ]);
      if (deps.rawDir || deps.rawDir === undefined) {
        await appendRaw(candidates, source.id, deps.rawDir ?? rawDirDefault(), deps.maxRawRows ?? 500).catch(() => null);
      }
      return {
        run: { sourceId: source.id, ok: true, candidates: candidates.length, durationMs: deps.now() - t0 },
        candidates,
      };
    } catch (e) {
      const aborted = controller.signal.aborted;
      return {
        run: {
          sourceId: source.id,
          ok: false,
          error: aborted ? `timed out after ${timeoutMs}ms` : (e as Error)?.message ?? "fetch failed",
          candidates: 0,
          durationMs: deps.now() - t0,
        },
        candidates: [],
      };
    } finally {
      clearTimeout(timer);
      callerSignal?.removeEventListener("abort", onAbort);
    }
  });

  const all = runs.flatMap((r) => r.candidates);
  const records = verifyBatch(req.dataset, all, { now: deps.now() });
  const canonical = canonicalOnly(records);

  let written = 0;
  const writesAllowed = deps.allowWrites === true && (deps.envAllowWrites ?? process.env.AGENT_ALLOW_WRITES) === "1";
  if (deps.writeCanonical && canonical.length) {
    if (writesAllowed) written = await deps.writeCanonical(canonical);
    else notes.push("canonical write skipped: writes are disabled");
  }

  const status: ControllerResult["status"] = canonical.length
    ? "verified"
    : records.some((r) => r.status === "conflict")
      ? "conflict"
      : records.length
        ? "incomplete"
        : "no-data";

  const result: ControllerResult = {
    requestId: `${req.dataset}-${started}-${Math.random().toString(36).slice(2, 6)}`,
    dataset: req.dataset,
    status,
    sources: runs.map((r) => r.run),
    records,
    canonical,
    written,
    cached: false,
    durationMs: deps.now() - started,
    notes,
  };
  void sourceById;
  return result;
}

/** For tests and the admin API: clear in-flight requests. */
export function resetInFlight(): void {
  inFlight.clear();
}
