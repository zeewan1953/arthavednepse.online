import type {
  AtharvStockQuote,
  AtharvIndexQuote,
  AtharvValidationIssue,
  AtharvValidationResult,
} from "./types";

const STALE_AFTER_MS = 5 * 60 * 1000; // 5 minutes

export function validateStock(q: AtharvStockQuote, now = Date.now()): AtharvValidationIssue[] {
  const issues: AtharvValidationIssue[] = [];
  if (!q.symbol) issues.push({ kind: "missing", field: "symbol", symbol: q.symbol, message: "missing symbol" });
  if (q.close == null && q.open == null && q.high == null && q.low == null) {
    issues.push({ kind: "missing", field: "price", symbol: q.symbol, message: "no price data" });
  }
  const prices = [q.open, q.high, q.low, q.close].filter((n) => typeof n === "number") as number[];
  for (const p of prices) {
    if (!Number.isFinite(p) || p < 0) {
      issues.push({ kind: "invalid_price", field: "price", symbol: q.symbol, message: `invalid price ${p}` });
    }
  }
  if (q.high != null && q.low != null && q.high < q.low) {
    issues.push({ kind: "invalid_price", field: "high/low", symbol: q.symbol, message: "high < low" });
  }
  if (!q.timestamp || now - q.timestamp > STALE_AFTER_MS) {
    issues.push({ kind: "stale", field: "timestamp", symbol: q.symbol, message: "data stale or missing timestamp" });
  }
  if (q.source === "unknown") {
    issues.push({ kind: "unreliable_source", field: "source", symbol: q.symbol, message: "unknown source" });
  }
  return issues;
}

export function validateIndex(q: AtharvIndexQuote, now = Date.now()): AtharvValidationIssue[] {
  const issues: AtharvValidationIssue[] = [];
  if (!q.name) issues.push({ kind: "missing", field: "name", message: "missing index name" });
  const prices = [q.open, q.high, q.low, q.close].filter((n) => typeof n === "number") as number[];
  if (prices.length === 0) issues.push({ kind: "missing", field: "price", message: "no index price data" });
  for (const p of prices) {
    if (!Number.isFinite(p) || p < 0) issues.push({ kind: "invalid_price", field: "price", message: `invalid price ${p}` });
  }
  if (q.high != null && q.low != null && q.high < q.low) {
    issues.push({ kind: "invalid_price", field: "high/low", message: "high < low" });
  }
  if (!q.timestamp || now - q.timestamp > STALE_AFTER_MS) {
    issues.push({ kind: "stale", field: "timestamp", message: "data stale or missing timestamp" });
  }
  if (q.source === "unknown") {
    issues.push({ kind: "unreliable_source", field: "source", message: "unknown source" });
  }
  return issues;
}

export function detectDuplicates<T extends { symbol?: string; name?: string }>(items: T[]): AtharvValidationIssue[] {
  const seen = new Set<string>();
  const issues: AtharvValidationIssue[] = [];
  for (const it of items) {
    const key = (it.symbol ?? it.name ?? "").toLowerCase();
    if (!key) continue;
    if (seen.has(key)) {
      issues.push({ kind: "duplicate", message: `duplicate entry: ${key}` });
    } else {
      seen.add(key);
    }
  }
  return issues;
}

export function validateSnapshot(
  stocks: AtharvStockQuote[],
  indices: AtharvIndexQuote[],
  now = Date.now(),
): AtharvValidationResult {
  const issues: AtharvValidationIssue[] = [];
  issues.push(...detectDuplicates(stocks));
  issues.push(...detectDuplicates(indices));
  for (const s of stocks) issues.push(...validateStock(s, now));
  for (const i of indices) issues.push(...validateIndex(i, now));
  return { ok: issues.length === 0, issues, checkedAt: now };
}
