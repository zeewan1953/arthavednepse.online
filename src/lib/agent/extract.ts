/**
 * Extraction engine (steps 2-3).
 *
 * Flow: robots.txt → fetch → classify → adapter → mapping → normalise.
 * Adapters: JSON API, HTML table, JSON-LD, and a Playwright worker for pages
 * that are built by JavaScript or need permitted pagination.
 *
 * Nothing is written here. Missing values stay null. An uncertain mapping
 * stops the run. Access walls and CAPTCHAs are reported, never bypassed.
 */

import {
  classifyBody,
  findRecordArray,
  parseTableRows,
  type Classification,
} from "./classify";
import { extractJsonLd } from "./jsonld";
import { autoMap, toRecord, type MappingResult } from "./mapping";
import {
  createHostLimiter,
  detectBlock,
  fetchText,
  hostOf,
  robotsAllows,
  type FetchLike,
} from "./net";
import type { BrowserEngine, BrowserPage } from "./browser/types";
import type { DatasetKind, ExtractedRecord, ExtractionResult, SourceMethod } from "./types";
import { REQUIRED_FIELDS } from "./validate";

export type ExtractionErrorKind =
  | "blocked"
  | "robots"
  | "timeout"
  | "http"
  | "invalid-response"
  | "unsupported"
  | "mapping-required"
  | "launch";

export class ExtractionError extends Error {
  constructor(readonly kind: ExtractionErrorKind, message: string) {
    super(message);
  }
}

export type ExtractRequest = {
  url: string;
  method?: SourceMethod;
  /** Internal field -> source field. Required when auto detection is unsure. */
  mapping?: Record<string, string>;
  /** JSON path of the record array, e.g. "data.content". */
  recordPath?: string;
  /** Which HTML table to use. Default 0. */
  tableIndex?: number;
  /** Dataset to build. Default: the first one the classifier reports. */
  dataset?: DatasetKind;
  /** Wait for this selector before reading a browser-rendered page. */
  waitForSelector?: string;
  /** Permitted next-page navigation for browser and HTML pages. */
  pagination?: { nextSelector: string; maxPages: number };
  /** Use the browser worker for JS-built pages. Default true. */
  allowBrowser?: boolean;
};

export type ExtractOutcome = {
  ok: boolean;
  url: string;
  method: SourceMethod;
  classification: Classification;
  mapping: MappingResult;
  extraction: ExtractionResult;
  records: ExtractedRecord[];
  notes: string[];
  error?: string;
  errorKind?: ExtractionErrorKind;
};

export type ExtractDeps = {
  client?: FetchLike;
  now?: () => number;
  timeoutMs?: number;
  /** Skip robots.txt (tests and endpoints the admin owns). */
  skipRobots?: boolean;
  /** Injected browser engine. Default: the Playwright worker. */
  browser?: BrowserEngine;
};

const robotsCache = new Map<string, { expires: number; text: string | null }>();
const limitHost = createHostLimiter(1_000);

async function robotsFor(client: FetchLike, url: string, now: number, timeoutMs: number): Promise<string | null> {
  const origin = new URL(url).origin;
  const hit = robotsCache.get(origin);
  if (hit && hit.expires > now) return hit.text;
  let text: string | null = null;
  try {
    const res = await fetchText(client, `${origin}/robots.txt`, { timeoutMs });
    text = res.status === 200 ? res.body : null;
  } catch {
    text = null; // robots.txt unreachable: treat as no robots file
  }
  robotsCache.set(origin, { expires: now + 60 * 60_000, text });
  return text;
}

function parseJsonBody(body: string): unknown {
  try {
    return JSON.parse(body);
  } catch {
    throw new ExtractionError("invalid-response", "body is not valid JSON");
  }
}

function pickRecords(parsed: unknown, recordPath?: string): Array<Record<string, unknown>> {
  if (recordPath) {
    let cursor: unknown = parsed;
    for (const part of recordPath.split(".").filter(Boolean)) {
      if (cursor && typeof cursor === "object") cursor = (cursor as Record<string, unknown>)[part];
      else {
        cursor = undefined;
        break;
      }
    }
    if (!Array.isArray(cursor)) {
      throw new ExtractionError("invalid-response", `recordPath "${recordPath}" is not an array`);
    }
    return cursor.filter((v): v is Record<string, unknown> => Boolean(v) && typeof v === "object" && !Array.isArray(v));
  }
  const found = findRecordArray(parsed);
  if (!found) throw new ExtractionError("invalid-response", "no array of records in the JSON body");
  return found.records;
}

type Part = {
  records: ExtractedRecord[];
  mapping: MappingResult;
  classification: Classification;
  method: SourceMethod;
  notes: string[];
  error?: string;
  errorKind?: ExtractionErrorKind;
};

function resolveMapping(request: ExtractRequest, dataset: DatasetKind, fields: string[]): MappingResult {
  return request.mapping
    ? { mapping: request.mapping, missing: [], confidence: "high", notes: ["explicit mapping from the source registry"] }
    : autoMap(dataset, fields, REQUIRED_FIELDS[dataset]);
}

/** JSON body → records. */
function jsonPart(body: string, classification: Classification, request: ExtractRequest, dataset: DatasetKind, url: string, indexBase = 0): Part {
  let rows: Array<Record<string, unknown>>;
  try {
    rows = pickRecords(parseJsonBody(body), request.recordPath ?? classification.json?.recordPath ?? undefined);
  } catch (e) {
    return {
      records: [],
      mapping: { mapping: {}, missing: [], confidence: "low", notes: [] },
      classification,
      method: "json-api",
      notes: [],
      error: (e as Error).message,
      errorKind: (e as ExtractionError).kind ?? "invalid-response",
    };
  }
  if (!rows.length) {
    return { records: [], mapping: { mapping: {}, missing: [], confidence: "low", notes: [] }, classification, method: "json-api", notes: [], error: "record array is empty", errorKind: "invalid-response" };
  }
  const fields = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const mapping = resolveMapping(request, dataset, fields);
  if (!request.mapping && mapping.confidence !== "high") {
    return {
      records: [],
      mapping,
      classification,
      method: "json-api",
      notes: mapping.notes,
      error: `field mapping is uncertain (${mapping.missing.join(", ") || "no fields matched"}); set it before collection`,
      errorKind: "mapping-required",
    };
  }
  const records = rows.map((row, i) => toRecord(dataset, mapping.mapping, row, url, indexBase + i));
  return { records, mapping, classification, method: "json-api", notes: mapping.notes };
}

/** One HTML page → records from its table or its JSON-LD. */
function htmlPart(html: string, url: string, request: ExtractRequest, dataset: DatasetKind | undefined, indexBase = 0): Part {
  const classification = classifyBody({ url, status: 200, contentType: "text/html", body: html });

  if (classification.kind === "json-ld") {
    if (!dataset) {
      return { records: [], mapping: { mapping: {}, missing: [], confidence: "low", notes: [] }, classification, method: "dataset", notes: [], error: "JSON-LD found but the dataset is unclear", errorKind: "mapping-required" };
    }
    const ld = extractJsonLd(html, dataset, url, request.mapping, indexBase);
    return {
      records: ld.records,
      mapping: ld.mapping,
      classification,
      method: "dataset",
      notes: ld.notes,
      error: ld.ok ? undefined : ld.error,
      errorKind: ld.ok ? undefined : ld.errorKind,
    };
  }

  if (classification.kind !== "html-table") {
    return {
      records: [],
      mapping: { mapping: {}, missing: [], confidence: "low", notes: [] },
      classification,
      method: "html",
      notes: classification.notes,
      error: classification.notes.join("; ") || "no table on the page",
      errorKind: "unsupported",
    };
  }

  const table = parseTableRows(html, request.tableIndex ?? 0);
  if (!table || !table.rows.length) {
    return { records: [], mapping: { mapping: {}, missing: [], confidence: "low", notes: [] }, classification, method: "html", notes: [], error: `table ${request.tableIndex ?? 0} is missing or empty`, errorKind: "invalid-response" };
  }
  const ds = request.dataset ?? dataset ?? classification.datasets[0];
  if (!ds) {
    return { records: [], mapping: { mapping: {}, missing: [], confidence: "low", notes: [] }, classification, method: "html", notes: [], error: "table found but the market dataset is unclear; set it", errorKind: "mapping-required" };
  }
  const mapping = resolveMapping(request, ds, table.headers);
  if (!request.mapping && mapping.confidence !== "high") {
    return {
      records: [],
      mapping,
      classification,
      method: "html",
      notes: mapping.notes,
      error: `table headers do not give a certain mapping (${mapping.missing.join(", ") || "no columns matched"}); set it`,
      errorKind: "mapping-required",
    };
  }
  const records = table.rows.map((row, i) => {
    const obj: Record<string, unknown> = {};
    table.headers.forEach((h, c) => (obj[h || `column${c}`] = row[c] ?? null));
    return toRecord(ds, mapping.mapping, obj, url, indexBase + i);
  });
  return { records, mapping, classification, method: "html", notes: mapping.notes };
}

/** Merge records from several permitted pages of one site. */
function mergeParts(parts: Part[], url: string, now: number, fallbackMethod: SourceMethod): ExtractOutcome {
  const first = parts[0];
  const records = parts.flatMap((p) => p.records);
  const notes = [...new Set(parts.flatMap((p) => p.notes))];
  const method = parts.find((p) => p.records.length)?.method ?? fallbackMethod;
  const mapping = parts.find((p) => p.records.length)?.mapping ?? first.mapping;

  if (!records.length) {
    const bad = parts.find((p) => p.error) ?? first;
    return {
      ok: false,
      url,
      method,
      classification: bad.classification,
      mapping: bad.mapping,
      extraction: { method, sourceUrl: url, fetchedAt: new Date(now).toISOString(), records: [] },
      records: [],
      notes,
      error: bad.error ?? "no records were extracted",
      errorKind: bad.errorKind ?? "unsupported",
    };
  }

  return {
    ok: true,
    url,
    method,
    classification: first.classification,
    mapping,
    extraction: { method, sourceUrl: url, fetchedAt: new Date(now).toISOString(), records },
    records,
    notes: [...notes, ...parts.filter((p) => p.error).map((p) => `page skipped: ${p.error}`)],
  };
}

async function defaultBrowser(): Promise<BrowserEngine> {
  const { playwrightEngine } = await import("./browser/client");
  return playwrightEngine;
}

/**
 * Fetch, classify and extract one URL. Never throws for expected problems;
 * returns an outcome report with ok=false and the reason instead.
 */
export async function extractUrl(request: ExtractRequest, deps: ExtractDeps = {}): Promise<ExtractOutcome> {
  const client = deps.client ?? (await import("./net")).defaultFetch;
  const now = deps.now?.() ?? Date.now();
  const timeoutMs = deps.timeoutMs ?? 15_000;
  const fallbackMethod: SourceMethod = request.method === "browser" ? "browser" : request.method === "html" ? "html" : "json-api";
  const emptyClassification = classifyBody({ url: request.url, status: 0, contentType: null, body: "" });
  const emptyMapping: MappingResult = { mapping: {}, missing: [], confidence: "low", notes: [] };
  const fail = (kind: ExtractionErrorKind, message: string, extra: Partial<ExtractOutcome> = {}): ExtractOutcome => ({
    ok: false,
    url: request.url,
    method: fallbackMethod,
    classification: emptyClassification,
    mapping: emptyMapping,
    extraction: { method: fallbackMethod, sourceUrl: request.url, fetchedAt: new Date(now).toISOString(), records: [] },
    records: [],
    notes: [],
    error: message,
    errorKind: kind,
    ...extra,
  });

  if (!/^https?:\/\//i.test(request.url)) return fail("unsupported", "url must start with http:// or https://");

  if (!deps.skipRobots) {
    try {
      const robots = await robotsFor(client, request.url, now, Math.min(timeoutMs, 8_000));
      const target = new URL(request.url);
      if (!robotsAllows(robots, target.pathname + target.search)) {
        return fail("robots", "robots.txt disallows this path for the agent; it will not be read");
      }
    } catch {
      // A bad robots URL must not block; access checks below still apply.
    }
  }

  // ── Browser path: JS pages and permitted pagination ─────────────────────
  if (request.method === "browser") {
    const engine = deps.browser ?? (await defaultBrowser());
    const rendered = await engine({
      url: request.url,
      timeoutMs: Math.max(timeoutMs, 45_000),
      waitForSelector: request.waitForSelector,
      pagination: request.pagination,
    });
    if (!rendered.ok) {
      const kind: ExtractionErrorKind =
        rendered.errorKind === "timeout" ? "timeout" : rendered.errorKind === "blocked" ? "blocked" : rendered.errorKind === "launch" ? "launch" : "unsupported";
      return fail(kind, rendered.error ?? "browser render failed", { notes: rendered.notes });
    }
    const dataset = request.dataset;
    const parts: Part[] = [];
    let base = 0;
    for (const page of rendered.pages as BrowserPage[]) {
      const part = htmlPart(page.html, page.url, request, dataset, base);
      parts.push(part);
      base += part.records.length;
    }
    const merged = mergeParts(parts, request.url, now, "browser");
    merged.method = "browser";
    merged.extraction.method = "browser";
    return { ...merged, notes: [...merged.notes, ...rendered.notes] };
  }

  await limitHost(hostOf(request.url), now).catch(() => 0);

  let res: { status: number; body: string; contentType: string | null };
  try {
    res = await fetchText(client, request.url, { timeoutMs });
  } catch (e) {
    const kind = (e as Error)?.name === "TimeoutError" || /timed out/i.test((e as Error)?.message ?? "") ? "timeout" : "http";
    return fail(kind, (e as Error)?.message ?? "request failed");
  }

  const block = detectBlock(res.status, res.body);
  if (block) return fail("blocked", block.message);

  const classification = classifyBody({
    url: request.url,
    status: res.status,
    contentType: res.contentType,
    body: res.body,
  });

  if (classification.kind === "error") {
    const kind: ExtractionErrorKind = res.status >= 400 ? "http" : "invalid-response";
    return fail(kind, classification.notes.join("; ") || `HTTP ${res.status}`, { classification });
  }

  if (classification.kind === "unsupported" && classification.notes.some((n) => n.includes("no array of records"))) {
    return fail("invalid-response", "record array is empty", { classification });
  }

  // ── JSON API ────────────────────────────────────────────────────────────
  if (classification.kind === "json-api") {
    const dataset = request.dataset ?? classification.datasets[0];
    if (!dataset) {
      return fail("mapping-required", "JSON records found but no market dataset is clear; set the dataset and field mapping", { classification });
    }
    const part = jsonPart(res.body, classification, request, dataset, request.url);
    return mergeParts([part], request.url, now, "json-api");
  }

  // ── HTML table or JSON-LD ───────────────────────────────────────────────
  if (classification.kind === "html-table" || classification.kind === "json-ld") {
    const part = htmlPart(res.body, request.url, request, request.dataset ?? classification.datasets[0]);
    const merged = mergeParts([part], request.url, now, part.method);
    // A table with paging is followed page by page through the browser,
    // because a plain fetch cannot click "next".
    if (merged.ok && request.pagination && request.pagination.maxPages > 1 && request.allowBrowser !== false) {
      const engine = deps.browser ?? (await defaultBrowser());
      const rendered = await engine({
        url: request.url,
        timeoutMs: Math.max(timeoutMs, 45_000),
        waitForSelector: request.waitForSelector,
        pagination: request.pagination,
      });
      if (rendered.ok && rendered.pages.length > 1) {
        const parts: Part[] = [];
        let base = 0;
        for (const page of rendered.pages) {
          const p = htmlPart(page.html, page.url, request, request.dataset ?? classification.datasets[0], base);
          parts.push(p);
          base += p.records.length;
        }
        const all = mergeParts(parts, request.url, now, "browser");
        if (all.ok) {
          return {
            ...all,
            method: "browser",
            extraction: { ...all.extraction, method: "browser" },
            notes: [...all.notes, `pagination followed ${rendered.pages.length} page(s)`],
          };
        }
      }
    }
    return merged;
  }

  // ── JS-built page: use the browser worker ──────────────────────────────
  if (classification.kind === "requires-browser") {
    if (request.allowBrowser === false) {
      return fail("unsupported", "page is built by JavaScript and browser use is off for this source", { classification });
    }
    const engine = deps.browser ?? (await defaultBrowser());
    const rendered = await engine({
      url: request.url,
      timeoutMs: Math.max(timeoutMs, 45_000),
      waitForSelector: request.waitForSelector,
      pagination: request.pagination,
    });
    if (!rendered.ok) {
      const kind: ExtractionErrorKind =
        rendered.errorKind === "timeout" ? "timeout" : rendered.errorKind === "blocked" ? "blocked" : rendered.errorKind === "launch" ? "launch" : "unsupported";
      return fail(kind, rendered.error ?? "browser render failed", { classification, notes: rendered.notes });
    }
    const parts: Part[] = [];
    let base = 0;
    for (const page of rendered.pages) {
      const p = htmlPart(page.html, page.url, request, request.dataset, base);
      parts.push(p);
      base += p.records.length;
    }
    const merged = mergeParts(parts, request.url, now, "browser");
    merged.method = "browser";
    merged.extraction.method = "browser";
    return { ...merged, notes: [...merged.notes, ...rendered.notes] };
  }

  return fail("unsupported", classification.notes.join("; ") || "no supported data found", { classification });
}

/** Adapter used by the agent core. Throws on failure so retry and logging work. */
export async function extractForSource(
  source: {
    id: string;
    url: string;
    method: SourceMethod;
    mapping?: Record<string, string>;
    recordPath?: string;
    tableIndex?: number;
    datasets: DatasetKind[];
    waitForSelector?: string;
    pagination?: { nextSelector: string; maxPages: number };
  },
  deps: ExtractDeps = {},
): Promise<{ extraction: ExtractionResult; classification: Classification; mapping: MappingResult; notes: string[] }> {
  const request: ExtractRequest = {
    url: source.url,
    method: source.method,
    mapping: source.mapping,
    recordPath: source.recordPath,
    tableIndex: source.tableIndex,
    dataset: source.datasets[0],
    waitForSelector: source.waitForSelector,
    pagination: source.pagination,
  };
  const outcome = await extractUrl(request, deps);
  if (!outcome.ok) {
    throw new ExtractionError(outcome.errorKind ?? "invalid-response", `${source.id}: ${outcome.error}`);
  }
  return {
    extraction: outcome.extraction,
    classification: outcome.classification,
    mapping: outcome.mapping,
    notes: outcome.notes,
  };
}
