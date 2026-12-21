/**
 * JSON-LD adapter (step 3).
 *
 * Reads structured data blocks (`application/ld+json`) and turns the objects
 * inside them into internal records. Values are read by an explicit mapping
 * when one is given (dot paths allowed, e.g. "offers.price"). Without a
 * mapping it uses the same exact-alias rules as the other adapters and stops
 * when they are not certain.
 */

import { autoMap, toRecord, type MappingResult } from "./mapping";
import type { DatasetKind, ExtractedRecord } from "./types";
import { REQUIRED_FIELDS } from "./validate";

export type JsonLdResult = {
  ok: boolean;
  records: ExtractedRecord[];
  mapping: MappingResult;
  types: string[];
  error?: string;
  errorKind?: "mapping-required" | "invalid-response";
  notes: string[];
};

/** Every object inside the JSON-LD blocks, including @graph members. */
export function collectJsonLdObjects(html: string): { objects: Array<Record<string, unknown>>; types: string[] } {
  const objects: Array<Record<string, unknown>> = [];
  const types = new Set<string>();
  const re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;

  const addType = (value: unknown): void => {
    if (typeof value === "string") types.add(value);
    if (Array.isArray(value)) value.forEach((v) => typeof v === "string" && types.add(v));
  };

  const visit = (value: unknown): void => {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (!value || typeof value !== "object") return;
    const obj = value as Record<string, unknown>;
    addType(obj["@type"]);
    objects.push(obj);
    for (const key of ["@graph", "itemListElement", "item", "offers", "mainEntity"]) {
      if (obj[key]) visit(obj[key]);
    }
  };

  while ((match = re.exec(html)) !== null) {
    try {
      visit(JSON.parse(match[1]));
    } catch {
      // A broken block is skipped, never repaired.
    }
  }
  return { objects, types: [...types] };
}

export function extractJsonLd(
  html: string,
  dataset: DatasetKind,
  sourceUrl: string,
  mapping?: Record<string, string>,
  indexBase = 0,
): JsonLdResult {
  const { objects, types } = collectJsonLdObjects(html);
  const emptyMapping: MappingResult = { mapping: {}, missing: [], confidence: "low", notes: [] };

  if (!objects.length) {
    return { ok: false, records: [], mapping: emptyMapping, types, error: "no JSON-LD objects found", errorKind: "invalid-response", notes: [] };
  }

  const fields = [...new Set(objects.flatMap((o) => Object.keys(o)))];
  const resolved: MappingResult = mapping
    ? { mapping, missing: [], confidence: "high", notes: ["explicit mapping from the source registry"] }
    : autoMap(dataset, fields, REQUIRED_FIELDS[dataset]);

  if (!mapping && resolved.confidence !== "high") {
    return {
      ok: false,
      records: [],
      mapping: resolved,
      types,
      error: `JSON-LD mapping is uncertain (${resolved.missing.join(", ") || "no fields matched"}); set it before collection`,
      errorKind: "mapping-required",
      notes: resolved.notes,
    };
  }

  const records = objects
    .map((obj, i) => toRecord(dataset, resolved.mapping, obj, sourceUrl, indexBase + i))
    .filter((r) => Object.values(r.values).some((v) => v !== null && v !== undefined && v !== ""));

  if (!records.length) {
    return {
      ok: false,
      records: [],
      mapping: resolved,
      types,
      error: "JSON-LD objects have no values for the mapped fields",
      errorKind: "invalid-response",
      notes: resolved.notes,
    };
  }

  return { ok: true, records, mapping: resolved, types, notes: [`JSON-LD types: ${types.join(", ") || "none"}`] };
}
