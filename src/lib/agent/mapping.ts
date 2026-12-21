/**
 * Field mapping and value normalisation (step 2).
 *
 * Safety rule: a field is mapped only when a known alias matches exactly
 * (case and separators ignored). If a required field has no match, the mapping
 * is reported as uncertain and extraction stops until an administrator sets it.
 * Dates are normalised only when the format is unambiguous.
 */

import type { DatasetKind, ExtractedRecord } from "./types";

export const FIELD_ALIASES: Record<DatasetKind, Record<string, string[]>> = {
  "daily-bars": {
    symbol: ["symbol", "ticker", "scrip", "securitysymbol", "stocksymbol"],
    tradeDate: ["tradedate", "date", "businessdate", "asof", "asofdate"],
    open: ["open", "openprice", "openingprice", "op"],
    high: ["high", "highprice", "h"],
    low: ["low", "lowprice", "l"],
    close: ["close", "closeprice", "ltp", "lasttradedprice", "lastprice", "last"],
    volume: ["volume", "qty", "quantity", "tradedquantity", "totalquantity", "totaltradequantity"],
    turnover: ["turnover", "value", "tradedvalue", "amount", "totaltradedvalue"],
    prevClose: ["prevclose", "previousclose", "yesterdayclose"],
    trades: ["trades", "notrades", "transactions"],
  },
  "index-daily": {
    indexName: ["indexname", "index", "name"],
    tradeDate: ["tradedate", "date", "businessdate", "asof"],
    open: ["open", "openprice", "op"],
    high: ["high", "highprice", "h"],
    low: ["low", "lowprice", "l"],
    close: ["close", "closeprice", "currentvalue", "current"],
    change: ["change", "pointchange", "changevalue"],
    perChange: ["perchange", "percentchange", "changepercent", "pct"],
    volume: ["volume", "qty", "quantity"],
  },
  "broker-summary": {
    brokerCode: ["brokercode", "broker", "brokerid", "code"],
    brokerName: ["brokername", "name"],
    tradeDate: ["tradedate", "date", "businessdate"],
    purchaseAmt: ["purchaseamt", "purchase", "buyamt", "buyamount", "buy"],
    sellAmt: ["sellamt", "sell", "sellamount"],
    netAmt: ["netamt", "net"],
    totalAmt: ["totalamt", "total"],
  },
  floorsheet: {
    tradeDate: ["tradedate", "date", "businessdate"],
    stockSymbol: ["stocksymbol", "symbol", "scrip"],
    securityName: ["securityname", "companyname", "name"],
    buyerMemberId: ["buyermemberid", "buyerbroker", "buyer", "buyermember"],
    sellerMemberId: ["sellermemberid", "sellerbroker", "seller", "sellermember"],
    contractQuantity: ["contractquantity", "quantity", "qty", "shares"],
    contractAmount: ["contractamount", "amount", "value", "totalamount"],
    contractRate: ["contractrate", "rate", "price"],
  },
  news: {
    title: ["title", "headline", "news"],
    publishedAt: ["publishedat", "pubdate", "date", "published"],
    url: ["url", "link"],
    source: ["source", "publisher"],
  },
  fundamentals: {
    symbol: ["symbol", "ticker", "scrip"],
    companyName: ["companyname", "name", "company"],
    sector: ["sector", "industry"],
    eps: ["eps", "earningpershare"],
    peRatio: ["peratio", "pe", "p/e"],
    bookValue: ["bookvalue", "nav"],
  },
};

const NUMERIC_FIELDS = new Set([
  "open", "high", "low", "close", "prevClose", "volume", "turnover", "trades",
  "change", "perChange", "purchaseAmt", "sellAmt", "netAmt", "totalAmt",
  "contractQuantity", "contractAmount", "contractRate", "eps", "peRatio", "bookValue",
]);

const DATE_FIELDS = new Set(["tradeDate", "publishedAt"]);

/** Lowercase without separators, for alias comparison only. */
export function normalizeFieldName(name: string): string {
  return name.toLowerCase().replace(/[\s_-]+/g, "");
}

export type MappingResult = {
  mapping: Record<string, string>;
  missing: string[];
  confidence: "high" | "medium" | "low";
  notes: string[];
};

/**
 * Map internal fields to source fields using exact alias matches.
 * `required` decides confidence: any miss makes the mapping uncertain.
 */
export function autoMap(
  dataset: DatasetKind,
  fields: string[],
  required: string[],
): MappingResult {
  const aliases = FIELD_ALIASES[dataset] ?? {};
  const byNormalised = new Map(fields.map((f) => [normalizeFieldName(f), f]));
  const mapping: Record<string, string> = {};
  const missing: string[] = [];
  const notes: string[] = [];

  for (const [internal, names] of Object.entries(aliases)) {
    const hit = names.map((n) => byNormalised.get(n)).find(Boolean);
    if (hit) mapping[internal] = hit;
  }
  for (const field of required) {
    if (!mapping[field]) missing.push(field);
  }
  const confidence = missing.length === 0 ? "high" : Object.keys(mapping).length > 0 ? "medium" : "low";
  if (missing.length) notes.push(`required fields not found by name: ${missing.join(", ")}`);

  return { mapping, missing, confidence, notes };
}

/**
 * Strip a currency/percent mark and thousands separators, then parse.
 * A comma is only a thousands separator when every group is 3 digits, so
 * "12,50" is refused instead of being read as 1250. No rounding, no guessing.
 */
export function normalizeNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (value == null) return null;
  const text = String(value).trim();
  if (!text) return null;

  let body = text.replace(/[ \u00a0]/g, "").replace(/^(rs\.?|npr)/i, "").replace(/%$/, "");
  let sign = "";
  if (body.startsWith("-")) {
    sign = "-";
    body = body.slice(1);
  }
  if (body.includes(",")) {
    const [intPart] = body.split(".");
    const groups = intPart.split(",");
    if (!/^\d{1,3}$/.test(groups[0]) || groups.slice(1).some((g) => !/^\d{3}$/.test(g))) return null;
  }
  const cleaned = sign + body.replace(/,/g, "");
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

const MONTHS: Record<string, string> = {
  jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06",
  jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12",
};

/**
 * Normalise an unambiguous date to YYYY-MM-DD.
 * Accepted: 2026-12-11, 2026/12/11, 11 Dec 2026, 11-Dec-2026.
 * Refused (null): 12/11/2026, because day-first and month-first look the same.
 */
export function normalizeDate(value: unknown): string | null {
  if (value == null) return null;
  const text = String(value).trim();
  if (!text) return null;

  const iso = text.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (iso) {
    const [, y, m, d] = iso;
    const month = Number(m);
    const day = Number(d);
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    return `${y}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }

  const named = text.match(/^(\d{1,2})[\s-]+([A-Za-z]{3,})[\s-]+(\d{4})$/);
  if (named) {
    const [, d, mon, y] = named;
    const month = MONTHS[mon.slice(0, 3).toLowerCase()];
    if (!month) return null;
    return `${y}-${month}-${String(Number(d)).padStart(2, "0")}`;
  }

  return null;
}

/** Convert one raw row into an internal record. Missing values stay null. */
export function toRecord(
  dataset: DatasetKind,
  mapping: Record<string, string>,
  row: Record<string, unknown> | string[],
  sourceUrl: string,
  index: number,
): ExtractedRecord {
  const pick = (sourceField: string): unknown => {
    if (Array.isArray(row)) {
      const at = Number(sourceField);
      return Number.isInteger(at) ? row[at] : undefined;
    }
    if (!sourceField.includes(".")) return row[sourceField];
    // Dot path, e.g. "offers.price" in JSON-LD.
    let cursor: unknown = row;
    for (const part of sourceField.split(".")) {
      if (cursor && typeof cursor === "object") cursor = (cursor as Record<string, unknown>)[part];
      else return undefined;
    }
    return cursor;
  };

  const values: Record<string, number | string | null> = {};
  for (const [internal, sourceField] of Object.entries(mapping)) {
    const raw = pick(sourceField);
    if (DATE_FIELDS.has(internal)) values[internal] = normalizeDate(raw);
    else if (NUMERIC_FIELDS.has(internal)) values[internal] = normalizeNumber(raw);
    else values[internal] = raw == null || String(raw).trim() === "" ? null : String(raw).trim();
  }

  const idParts =
    dataset === "daily-bars"
      ? [values.symbol, values.tradeDate]
      : dataset === "index-daily"
        ? [values.indexName, values.tradeDate]
        : dataset === "broker-summary"
          ? [values.brokerCode, values.tradeDate]
          : [values.tradeDate, values.stockSymbol, values.buyerMemberId, values.sellerMemberId];
  const key = idParts.every((p) => p != null && String(p) !== "") ? idParts.join(":") : `row-${index}`;

  return { key, dataset, values, sourceUrl };
}
