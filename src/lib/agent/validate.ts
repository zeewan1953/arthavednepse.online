/**
 * Record validation and duplicate detection for the agent.
 *
 * Rules follow the existing gate in src/lib/dual-source.ts (checkBar) and
 * src/lib/broker-validate.ts. Those modules are server-only, so the agent
 * applies the same rules here on plain data and the writer runs the official
 * gate again before any row reaches the database. Bad rows are dropped and
 * counted — never repaired, never invented.
 */

import type { DatasetKind, ExtractedRecord, ValidatedRecords, ValidationIssue } from "./types";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const REQUIRED_FIELDS: Record<DatasetKind, string[]> = {
  "daily-bars": ["symbol", "tradeDate", "open", "high", "low", "close", "volume"],
  "index-daily": ["indexName", "tradeDate", "open", "high", "low", "close"],
  "broker-summary": ["brokerCode", "tradeDate", "purchaseAmt", "sellAmt"],
  floorsheet: ["tradeDate", "stockSymbol", "buyerMemberId", "sellerMemberId", "contractQuantity", "contractAmount"],
  news: ["title", "publishedAt"],
  fundamentals: ["symbol"],
};

function num(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function str(v: unknown): string {
  return v === null || v === undefined ? "" : String(v).trim();
}

function todayNpt(now: number): string {
  return new Date(now).toLocaleDateString("en-CA", { timeZone: "Asia/Kathmandu" });
}

/** Validate one record. Returns the list of problems (empty means good). */
export function validateRecord(record: ExtractedRecord, now = Date.now()): string[] {
  const issues: string[] = [];
  const v = record.values ?? {};

  for (const field of REQUIRED_FIELDS[record.dataset] ?? []) {
    const value = v[field];
    if (value === null || value === undefined || (typeof value === "string" && !value.trim())) {
      issues.push(`missing_${field}`);
    }
  }
  if (issues.length) return issues;

  if (record.dataset === "daily-bars" || record.dataset === "index-daily") {
    const date = str(v.tradeDate);
    if (!DATE_RE.test(date)) issues.push("bad_trade_date");
    else if (date > todayNpt(now)) issues.push("future_date");

    const o = num(v.open), h = num(v.high), l = num(v.low), c = num(v.close);
    const vol = num(v.volume);
    if (c == null || c <= 0) issues.push("close_not_positive");
    if (o != null && o < 0) issues.push("bad_open");
    if (h != null && l != null && h > 0 && l > 0 && h < l) issues.push("high_lt_low");
    if (h != null && h > 0 && c != null && h < c) issues.push("high_lt_close");
    if (l != null && l > 0 && c != null && l > c) issues.push("low_gt_close");
    if (h != null && h > 0 && o != null && h < o) issues.push("high_lt_open");
    if (l != null && l > 0 && o != null && l > o) issues.push("low_gt_open");
    if (record.dataset === "daily-bars" && (vol == null || vol < 0)) issues.push("bad_volume");
  }

  if (record.dataset === "broker-summary") {
    if (!/^\d{1,3}$/.test(str(v.brokerCode))) issues.push("bad_broker_code");
    if (!DATE_RE.test(str(v.tradeDate))) issues.push("bad_trade_date");
    const p = num(v.purchaseAmt), s = num(v.sellAmt);
    if (p == null || p < 0) issues.push("bad_purchase_amount");
    if (s == null || s < 0) issues.push("bad_sell_amount");
  }

  if (record.dataset === "floorsheet") {
    if (!DATE_RE.test(str(v.tradeDate))) issues.push("bad_trade_date");
    if (!str(v.stockSymbol)) issues.push("missing_symbol");
    const qty = num(v.contractQuantity), amt = num(v.contractAmount);
    if (qty == null || qty <= 0) issues.push("bad_quantity");
    if (amt == null || amt <= 0) issues.push("bad_amount");
  }

  return issues;
}

/**
 * Validate a whole batch, drop bad rows, collapse duplicate keys.
 * The last record for one key wins, which matches the upsert writers.
 */
export function validateBatch(records: ExtractedRecord[], now = Date.now()): ValidatedRecords {
  const accepted: ExtractedRecord[] = [];
  const rejected: ValidationIssue[] = [];
  const indexByKey = new Map<string, number>();
  let duplicates = 0;

  for (const record of records) {
    const key = `${record.dataset}:${record.key}`;
    const issues = validateRecord(record, now);
    if (issues.length) {
      rejected.push({ key: record.key, issue: issues.join(",") });
      continue;
    }
    const existing = indexByKey.get(key);
    if (existing === undefined) {
      indexByKey.set(key, accepted.length);
      accepted.push(record);
    } else {
      // Last record wins, same as the upsert writers. The Map index keeps
      // this linear: the old findIndex scan per record was quadratic on
      // floorsheet-size batches.
      duplicates++;
      accepted[existing] = record;
    }
  }

  return { accepted, rejected, duplicates };
}

/** Stable hash of a batch, used to skip a write when nothing changed. */
export function batchHash(records: ExtractedRecord[]): string {
  const rows = records
    .map((r) => {
      const fields = Object.keys(r.values)
        .sort()
        .map((k) => `${k}=${String(r.values[k])}`)
        .join("&");
      return `${r.dataset}:${r.key}:${fields}`;
    })
    .sort();
  // Small non-crypto hash is enough for change detection (FNV-1a 32-bit).
  let h = 0x811c9dc5;
  const text = rows.join("|");
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `${rows.length}:${h.toString(16)}`;
}
