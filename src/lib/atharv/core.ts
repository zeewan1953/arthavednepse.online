import type {
  AtharvMarketSnapshot,
  AtharvDataQuality,
  AtharvStockQuote,
  AtharvIndexQuote,
} from "./types";
import { validateSnapshot } from "./validation";

const STALE_AFTER_MS = 5 * 60 * 1000;

export function assessQuality(
  stocks: AtharvStockQuote[],
  indices: AtharvIndexQuote[],
  now = Date.now(),
): AtharvDataQuality {
  const total = stocks.length + indices.length;
  let valid = 0;
  let missing = 0;
  let invalid = 0;
  for (const s of stocks) {
    if (s.close == null && s.open == null && s.high == null && s.low == null) missing++;
    else valid++;
    const prices = [s.open, s.high, s.low, s.close].filter((n) => typeof n === "number") as number[];
    if (prices.some((p) => !Number.isFinite(p) || p < 0)) invalid++;
  }
  for (const i of indices) {
    if (i.close == null && i.open == null && i.high == null && i.low == null) missing++;
    else valid++;
    const prices = [i.open, i.high, i.low, i.close].filter((n) => typeof n === "number") as number[];
    if (prices.some((p) => !Number.isFinite(p) || p < 0)) invalid++;
  }
  const stale =
    [...stocks, ...indices].some((q) => !q.timestamp || now - q.timestamp > STALE_AFTER_MS);
  const sources = new Set([...stocks, ...indices].map((q) => q.source));
  const reliable = sources.has("nepse") || sources.has("merolagani");
  const sourceReliability = reliable ? (sources.size === 1 ? 1 : 0.8) : 0.3;
  return { total, valid, missing, invalid, stale, sourceReliability, checkedAt: now };
}

export function generateWarnings(
  stocks: AtharvStockQuote[],
  indices: AtharvIndexQuote[],
  quality: AtharvDataQuality,
): string[] {
  const warnings: string[] = [];
  const v = validateSnapshot(stocks, indices);
  if (!v.ok) warnings.push(`${v.issues.length} validation issue(s) detected`);
  if (quality.missing > 0) warnings.push(`${quality.missing} record(s) missing price data`);
  if (quality.invalid > 0) warnings.push(`${quality.invalid} record(s) with invalid prices`);
  if (quality.stale) warnings.push("data is stale (>5 min)");
  if (quality.sourceReliability < 0.5) warnings.push("low source reliability");
  if (stocks.length === 0) warnings.push("no stock data available");
  if (indices.length === 0) warnings.push("no index data available");
  return warnings;
}

export function buildSnapshot(
  stocks: AtharvStockQuote[],
  indices: AtharvIndexQuote[],
  nepse?: AtharvIndexQuote | null,
): AtharvMarketSnapshot {
  const allIndices = nepse ? [nepse, ...indices] : indices;
  const quality = assessQuality(stocks, allIndices);
  const warnings = generateWarnings(stocks, allIndices, quality);
  return {
    generatedAt: Date.now(),
    nepse: nepse ?? undefined,
    subIndices: indices,
    stocks,
    quality,
    warnings,
  };
}

// Market context holder (in-memory, per process).
export class AtharvMarketContext {
  private snapshot: AtharvMarketSnapshot | null = null;
  set(s: AtharvMarketSnapshot) { this.snapshot = s; }
  get() { return this.snapshot; }
  clear() { this.snapshot = null; }
  age() { return this.snapshot ? Date.now() - this.snapshot.generatedAt : null; }
}

export const atharvContext = new AtharvMarketContext();
