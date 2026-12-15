/**
 * Website classification (step 2).
 *
 * Pure functions over a fetched body. The caller does the network part, so
 * this is easy to test with fixed HTML/JSON samples.
 *
 * A site is only called readable when the body really carries records we can
 * identify. Anything else is reported as unsupported or needs-browser. Nothing
 * is guessed: an unknown page never becomes "daily-bars".
 */

import type { DatasetKind } from "./types";

export type TableInfo = { index: number; headers: string[]; rowCount: number; sample: string[][] };

export type ClassificationKind =
  | "json-api"
  | "json-ld"
  | "html-table"
  | "html-page"
  | "requires-browser"
  | "blocked"
  | "unsupported"
  | "error";

export type Classification = {
  url: string;
  status: number;
  contentType: string | null;
  kind: ClassificationKind;
  datasets: DatasetKind[];
  /** high: records and field names are clear. low: a human must set the mapping. */
  confidence: "high" | "medium" | "low";
  needsMapping: boolean;
  tables: TableInfo[];
  json: { recordPath: string | null; recordCount: number; fields: string[]; types: string[] } | null;
  jsonLd: { types: string[] } | null;
  notes: string[];
};

const ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&nbsp;": " ",
};

export function stripHtml(input: string): string {
  return input
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (m) => ENTITIES[m] ?? m)
    .replace(/\s+/g, " ")
    .trim();
}

/** Every HTML table, with its first row as the header. */
export function parseTables(html: string): TableInfo[] {
  const tables: TableInfo[] = [];
  const tableRe = /<table\b[^>]*>([\s\S]*?)<\/table>/gi;
  let m: RegExpExecArray | null;
  let index = 0;

  while ((m = tableRe.exec(html)) !== null) {
    const body = m[1];
    const rows: string[][] = [];
    const rowRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
    let r: RegExpExecArray | null;
    while ((r = rowRe.exec(body)) !== null) {
      const cells: string[] = [];
      const cellRe = /<(th|td)\b[^>]*>([\s\S]*?)<\/\1>/gi;
      let c: RegExpExecArray | null;
      while ((c = cellRe.exec(r[1])) !== null) cells.push(stripHtml(c[2]));
      if (cells.length) rows.push(cells);
    }
    if (rows.length >= 2) {
      tables.push({
        index,
        headers: rows[0].map((h) => h || ""),
        rowCount: rows.length - 1,
        sample: rows.slice(1, 4),
      });
    }
    index++;
  }
  return tables;
}

/** Full rows of one table, header row first. Used by the HTML adapter. */
export function parseTableRows(html: string, tableIndex = 0): { headers: string[]; rows: string[][] } | null {
  const tableRe = /<table\b[^>]*>([\s\S]*?)<\/table>/gi;
  let index = 0;
  let match: RegExpExecArray | null;
  while ((match = tableRe.exec(html)) !== null) {
    if (index !== tableIndex) {
      index++;
      continue;
    }
    const rows: string[][] = [];
    const rowRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
    let r: RegExpExecArray | null;
    while ((r = rowRe.exec(match[1])) !== null) {
      const cells: string[] = [];
      const cellRe = /<(th|td)\b[^>]*>([\s\S]*?)<\/\1>/gi;
      let c: RegExpExecArray | null;
      while ((c = cellRe.exec(r[1])) !== null) cells.push(stripHtml(c[2]));
      if (cells.length) rows.push(cells);
    }
    if (rows.length < 2) return null;
    return { headers: rows[0].map((h) => h || ""), rows: rows.slice(1) };
  }
  return null;
}

/** JSON-LD blocks on a page. */
export function parseJsonLd(html: string): { types: string[]; records: unknown[] } {
  const blocks: unknown[] = [];
  const re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    try {
      blocks.push(JSON.parse(m[1]));
    } catch {
      // A broken block is skipped; it is not repaired.
    }
  }
  const types = new Set<string>();
  const records: unknown[] = [];
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (value && typeof value === "object") {
      const obj = value as Record<string, unknown>;
      const type = obj["@type"];
      if (typeof type === "string") types.add(type);
      if (Array.isArray(type)) type.forEach((t) => typeof t === "string" && types.add(t));
      if (obj["@graph"]) visit(obj["@graph"]);
      records.push(obj);
    }
  };
  blocks.forEach(visit);
  return { types: [...types], records };
}

/** Find the largest array of objects inside a JSON body. */
export function findRecordArray(
  data: unknown,
  maxDepth = 4,
): { path: string; records: Array<Record<string, unknown>> } | null {
  let best: { path: string; records: Array<Record<string, unknown>> } | null = null;

  const visit = (value: unknown, path: string, depth: number): void => {
    if (depth > maxDepth) return;
    if (Array.isArray(value)) {
      const objects = value.filter(
        (v): v is Record<string, unknown> => Boolean(v) && typeof v === "object" && !Array.isArray(v),
      );
      if (objects.length && (!best || objects.length > best.records.length)) {
        best = { path, records: objects };
      }
      return;
    }
    if (value && typeof value === "object") {
      for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
        visit(child, path ? `${path}.${key}` : key, depth + 1);
      }
    }
  };

  visit(data, "", 0);
  return best;
}

const FIELD_HINTS: Array<{ dataset: DatasetKind; any: RegExp[] }> = [
  { dataset: "daily-bars", any: [/^(symbol|ticker|scrip)$/i, /^(close|ltp|lastprice|closeprice)$/i, /^(volume|qty|quantity|tradedqty)$/i] },
  { dataset: "index-daily", any: [/^(index|indexname)$/i, /^(close|currentvalue|closeprice)$/i] },
  { dataset: "broker-summary", any: [/^(broker|brokercode|brokerid)$/i, /^(purchase|purchaseamt|buyamount|buyamt)$/i] },
  { dataset: "floorsheet", any: [/^(buyermemberid|buyerbroker)$/i, /^(sellermemberid|sellerbroker)$/i, /^(contractquantity|quantity)$/i] },
  { dataset: "news", any: [/^(title|headline)$/i, /^(publishedat|pubdate|date)$/i] },
  { dataset: "fundamentals", any: [/^(eps|pe|bookvalue|sector)$/i] },
];

export function detectDatasets(fields: string[]): DatasetKind[] {
  const found: DatasetKind[] = [];
  for (const hint of FIELD_HINTS) {
    const hits = hint.any.filter((re) => fields.some((f) => re.test(f.replace(/[\s_-]/g, "")))).length;
    if (hits >= (hint.dataset === "daily-bars" || hint.dataset === "floorsheet" ? 3 : 2)) found.push(hint.dataset);
  }
  return found;
}

const JS_MARKERS = [/id=["']__next["']/i, /window\.__NUXT__/, /ng-version=/, /data-reactroot/i, /Please enable JavaScript/i];

/** Classify one fetched body. */
export function classifyBody(input: {
  url: string;
  status: number;
  contentType: string | null;
  body: string;
}): Classification {
  const { url, status, contentType, body } = input;
  const notes: string[] = [];
  const base: Classification = {
    url,
    status,
    contentType,
    kind: "unsupported",
    datasets: [],
    confidence: "low",
    needsMapping: true,
    tables: [],
    json: null,
    jsonLd: null,
    notes,
  };

  if (status === 401 || status === 403 || status === 429) {
    return { ...base, kind: "blocked", notes: [`HTTP ${status}: access is not permitted for automatic reads`] };
  }
  if (status >= 400) {
    return { ...base, kind: "error", notes: [`HTTP ${status}`] };
  }

  const trimmed = body.trim();
  const looksJson = trimmed.startsWith("{") || trimmed.startsWith("[");
  const jsonType = /json/i.test(contentType ?? "");

  if (looksJson || jsonType) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return { ...base, kind: "error", notes: ["content-type is JSON but the body did not parse"] };
    }
    const found = findRecordArray(parsed);
    if (!found) {
      return { ...base, kind: "unsupported", notes: ["JSON body has no array of records"] };
    }
    const fields = [...new Set(found.records.flatMap((r) => Object.keys(r)))];
    const datasets = detectDatasets(fields);
    const confidence = datasets.length ? "high" : "low";
    return {
      ...base,
      kind: "json-api",
      datasets,
      confidence,
      needsMapping: confidence !== "high",
      json: { recordPath: found.path, recordCount: found.records.length, fields, types: [] },
      notes: datasets.length ? [] : ["JSON records found, but the market dataset is unclear; set the field mapping"],
    };
  }

  const tables = parseTables(body);
  if (tables.length) {
    const widest = [...tables].sort((a, b) => b.rowCount - a.rowCount)[0];
    const datasets = detectDatasets(widest.headers);
    const confidence = datasets.length ? "high" : "low";
    return {
      ...base,
      kind: "html-table",
      tables,
      datasets,
      confidence,
      needsMapping: confidence !== "high",
      notes: datasets.length ? [] : ["table found, but the market dataset is unclear; set the field mapping"],
    };
  }

  const ld = parseJsonLd(body);
  if (ld.types.length) {
    return {
      ...base,
      kind: "json-ld",
      jsonLd: { types: ld.types },
      notes: ["JSON-LD found; page content is descriptive, not a market table. Field mapping is required."],
    };
  }

  if (JS_MARKERS.some((re) => re.test(body))) {
    return { ...base, kind: "requires-browser", notes: ["page is built by JavaScript; browser automation is not enabled in this step"] };
  }

  return { ...base, kind: "unsupported", notes: ["no JSON records and no HTML table found"] };
}
