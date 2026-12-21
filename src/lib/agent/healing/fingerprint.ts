/**
 * Structure fingerprints (step 5).
 *
 * A fingerprint is a small, stable description of what a page offers: table
 * headers, table count, JSON record path and field names. Comparing two
 * fingerprints shows a layout change without storing page content.
 */

import { createHash } from "node:crypto";

import { findRecordArray, parseTables } from "../classify";

export type Fingerprint = {
  kind: "json-api" | "html-table" | "json-ld" | "unknown";
  tableCount: number;
  headers: string[];
  recordPath: string | null;
  fields: string[];
  hash: string;
};

export type FingerprintDiff = {
  changed: boolean;
  kindChanged: boolean;
  headersAdded: string[];
  headersRemoved: string[];
  fieldsAdded: string[];
  fieldsRemoved: string[];
  tableCountChanged: boolean;
  recordPathChanged: boolean;
  notes: string[];
};

export function computeFingerprint(input: { body: string; kind?: "json-api" | "html-table" | "json-ld" }): Fingerprint {
  const body = input.body;
  const tables = parseTables(body);
  const headers = tables[0]?.headers ?? [];

  let recordPath: string | null = null;
  let fields: string[] = [];
  let kind: Fingerprint["kind"] = input.kind ?? "unknown";

  const trimmed = body.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      const found = findRecordArray(JSON.parse(trimmed));
      if (found) {
        kind = "json-api";
        recordPath = found.path;
        fields = [...new Set(found.records.flatMap((r) => Object.keys(r)))].sort();
      }
    } catch {
      // not JSON; keep what the tables gave us
    }
  }
  if (!fields.length && headers.length) kind = "html-table";

  const core = {
    kind,
    tableCount: tables.length,
    headers: [...headers].sort(),
    recordPath,
    fields,
  };
  return { ...core, hash: createHash("sha256").update(JSON.stringify(core)).digest("hex").slice(0, 32) };
}

export function diffFingerprints(previous: Fingerprint, current: Fingerprint): FingerprintDiff {
  const inBoth = (a: string[], b: string[]) => a.filter((x) => b.includes(x));
  const headersAdded = current.headers.filter((h) => !previous.headers.includes(h));
  const headersRemoved = previous.headers.filter((h) => !current.headers.includes(h));
  const fieldsAdded = current.fields.filter((f) => !previous.fields.includes(f));
  const fieldsRemoved = previous.fields.filter((f) => !current.fields.includes(f));
  const kindChanged = previous.kind !== current.kind;
  const tableCountChanged = previous.tableCount !== current.tableCount;
  const recordPathChanged = (previous.recordPath ?? "") !== (current.recordPath ?? "");

  const changed = previous.hash !== current.hash;
  const notes: string[] = [];
  if (kindChanged) notes.push(`page type changed from ${previous.kind} to ${current.kind}`);
  if (headersAdded.length) notes.push(`new columns: ${headersAdded.join(", ")}`);
  if (headersRemoved.length) notes.push(`missing columns: ${headersRemoved.join(", ")}`);
  if (fieldsAdded.length) notes.push(`new fields: ${fieldsAdded.join(", ")}`);
  if (fieldsRemoved.length) notes.push(`missing fields: ${fieldsRemoved.join(", ")}`);
  if (tableCountChanged) notes.push(`table count ${previous.tableCount} -> ${current.tableCount}`);
  if (recordPathChanged) notes.push(`record path ${previous.recordPath ?? "(none)"} -> ${current.recordPath ?? "(none)"}`);
  if (!changed) notes.push("structure is unchanged");
  void inBoth;

  return { changed, kindChanged, headersAdded, headersRemoved, fieldsAdded, fieldsRemoved, tableCountChanged, recordPathChanged, notes };
}
