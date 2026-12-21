/**
 * Real source adapters for the two permitted public sources (step 7 stage 2).
 *
 * Both adapters were built from live responses and respect each site's own
 * rules: MeroLagani has no robots.txt rule (it returns its 404 page) so calls
 * stay at the slow existing rate; NepseTrading allows `/` in robots.txt.
 *
 * Volume semantics, proven by arithmetic on 2026-12-14 (see
 * docs/agent/OHLCV_VOLUME_RULES.md):
 *  - MeroLagani `q` (and `overall.q`) is CUMULATIVE DAILY quantity. The sum
 *    of every `turnover.detail[].q` equals `overall.q`, and the sum of every
 *    `turnover.detail[].t` equals `overall.t`. It is a day total, never a
 *    per-minute volume, and is only used as a daily bar volume.
 *  - NepseTrading's full-market table `Volume` is likewise the cumulative
 *    daily quantity. Its partial sum (280 of 357 symbols) is below the
 *    market total, which is consistent with a daily total over a subset.
 *  - MeroLagani floorsheet `Quantity` is an INDIVIDUAL TRADE quantity. It is
 *    parsed into tickets; no minute is derived from it because the
 *    transaction number does not carry a proven clock time.
 */

import { fetchMeroLaganiSummary } from "@/lib/merolagani";
import type { CandidateRecord } from "./verify";
import type { DataRequest } from "./controller";

const UA = "FinanceBot/1.0 (+https://merolagani.com)";

function num(v: unknown): number | null {
  const n = typeof v === "string" ? Number(v.replace(/[,\s]/g, "")) : Number(v);
  return Number.isFinite(n) ? n : null;
}

function stripTags(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tableRows(html: string): string[][] {
  const rows: string[][] = [];
  for (const m of html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...m[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((c) => stripTags(c[1]));
    if (cells.length) rows.push(cells);
  }
  return rows;
}

/** YYYY-MM-DD from MeroLagani's `2026/12/14 03:00:00` market timestamp. */
export function meroDate(d: string | undefined): string | null {
  const m = (d ?? "").match(/(\d{4})[/-](\d{2})[/-](\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

/**
 * Daily bars from `turnover.detail`: op/h/l/lp are the day's open, high, low
 * and last price; `q` is the cumulative daily quantity (proven above), so it
 * is a valid DAILY volume and nothing finer.
 */
export function meroDailyCandidates(
  detail: Array<{ s: string; op: number; h: number; l: number; lp: number; q: number; t: number }>,
  tradeDate: string,
  fetchedAt: number,
): CandidateRecord[] {
  const out: CandidateRecord[] = [];
  for (const r of detail) {
    const symbol = (r.s ?? "").trim().toUpperCase();
    const open = num(r.op), high = num(r.h), low = num(r.l), close = num(r.lp);
    const volume = num(r.q);
    if (!symbol || open == null || high == null || low == null || close == null || open <= 0 || high <= 0 || low <= 0 || close <= 0) continue;
    out.push({
      sourceId: "merolagani",
      dataset: "daily-bars",
      symbol,
      tradeDate,
      fetchedAt,
      values: { open, high, low, close, volume: volume != null && volume > 0 ? volume : null },
    });
  }
  return out;
}

export async function fetchMeroLaganiDataset(
  req: DataRequest,
  signal: AbortSignal,
): Promise<CandidateRecord[]> {
  const summary = await fetchMeroLaganiSummary();
  if (!summary) throw new Error("MeroLagani market summary unavailable");
  if (signal.aborted) throw new Error("aborted");
  const fetchedAt = Date.now();
  const tradeDate = meroDate(summary.overall?.d) ?? req.to ?? new Date(fetchedAt).toISOString().slice(0, 10);
  if (req.dataset === "daily-bars") {
    const all = meroDailyCandidates(summary.turnover?.detail ?? [], tradeDate, fetchedAt);
    return req.symbol ? all.filter((c) => c.symbol === req.symbol!.toUpperCase()) : all;
  }
  if (req.dataset === "market-summary") {
    const overall = summary.overall;
    return [{
      sourceId: "merolagani",
      dataset: "market-summary",
      symbol: "MARKET",
      tradeDate,
      fetchedAt,
      // `trades` is the transaction count; volume here is the cumulative
      // daily quantity, labelled as such by the dataset contract.
      values: { close: num(overall?.t), volume: num(overall?.q), trades: num(overall?.tn) },
    }];
  }
  return [];
}

/**
 * NepseTrading `/live-market` full-market table. Columns:
 * Symbol, LTP, Change, % Change, Open, High, Low, Prev. close, Volume,
 * Turnover (Rs). The first cell is the ticker glued to the company name
 * (`NABILNabil Bank Limited`), so the symbol is the leading uppercase run.
 * `Volume` is cumulative daily quantity (see header note) and is used only
 * as a daily volume. Rows without a positive open/high/low/close are left
 * out rather than guessed.
 */
export function parseNepseTradingTable(html: string, fetchedAt: number, tradeDate: string): CandidateRecord[] {
  const rows = tableRows(html);
  const out: CandidateRecord[] = [];
  let inTable = false;
  for (const cells of rows) {
    if (cells.length >= 10 && cells[1] === "LTP") { inTable = true; continue; }
    if (!inTable || cells.length < 10) continue;
    // Cell shape is <a>SYMBOL</a><span>company name</span>; when markup is
    // present the link text alone is the ticker. After tag stripping, split
    // on the first lowercase run: take the longest leading uppercase token
    // that is followed by a capitalised company name.
    const linked = cells[0].match(/^([A-Z0-9]{2,})\s/);
    const m = linked ?? cells[0].match(/^([A-Z0-9]{2,})(?=[A-Z][a-z])/);
    if (!m) continue;
    const open = num(cells[4]), high = num(cells[5]), low = num(cells[6]), close = num(cells[1]);
    const volume = num(cells[8]);
    if (open == null || high == null || low == null || close == null) continue;
    out.push({
      sourceId: "nepsetrading",
      dataset: "daily-bars",
      symbol: m[1],
      tradeDate,
      fetchedAt,
      values: { open, high, low, close, volume: volume != null && volume > 0 ? volume : null },
    });
  }
  return out;
}

export async function fetchNepseTradingDataset(
  req: DataRequest,
  signal: AbortSignal,
): Promise<CandidateRecord[]> {
  if (req.dataset !== "daily-bars" && req.dataset !== "market-summary") return [];
  const res = await fetch("https://nepsetrading.com/live-market", {
    signal,
    headers: { Accept: "text/html", "User-Agent": UA },
  });
  if (!res.ok) throw new Error(`NepseTrading HTTP ${res.status}`);
  const html = await res.text();
  const fetchedAt = Date.now();
  const tradeDate = req.to ?? new Date(fetchedAt).toISOString().slice(0, 10);
  const all = parseNepseTradingTable(html, fetchedAt, tradeDate);
  if (req.dataset === "daily-bars") {
    return req.symbol ? all.filter((c) => c.symbol === req.symbol!.toUpperCase()) : all;
  }
  const volume = all.reduce((s, c) => s + (c.values.volume ?? 0), 0);
  return [{
    sourceId: "nepsetrading",
    dataset: "market-summary",
    symbol: "MARKET",
    tradeDate,
    fetchedAt,
    values: { volume: volume > 0 ? volume : null },
  }];
}

/**
 * MeroLagani floorsheet page 1 (no paging: the ASP.NET postback needs a
 * viewstate round-trip and is not assumed). Each row is one executed trade;
 * `Quantity` is that trade's size. Amount must equal quantity × rate, which
 * the live page satisfies exactly, so mismatched rows are dropped.
 */
export type FloorsheetTicket = {
  txn: string;
  symbol: string;
  buyer: string;
  seller: string;
  quantity: number;
  rate: number;
  amount: number;
};

export function parseFloorsheetPage(html: string): FloorsheetTicket[] {
  const out: FloorsheetTicket[] = [];
  for (const cells of tableRows(html)) {
    if (cells.length < 8 || !/^\d{16}$/.test(cells[1])) continue;
    const quantity = num(cells[5]), rate = num(cells[6]), amount = num(cells[7]);
    if (quantity == null || rate == null || amount == null) continue;
    if (Math.abs(quantity * rate - amount) > 0.6) continue;
    out.push({
      txn: cells[1],
      symbol: cells[2].toUpperCase(),
      buyer: cells[3],
      seller: cells[4],
      quantity,
      rate,
      amount,
    });
  }
  return out;
}

/** Dispatcher used by the intelligence controller. */
export async function fetchIntelSource(
  sourceId: string,
  req: DataRequest,
  signal: AbortSignal,
): Promise<CandidateRecord[]> {
  if (signal.aborted) throw new Error("aborted");
  if (sourceId === "merolagani") return fetchMeroLaganiDataset(req, signal);
  if (sourceId === "nepsetrading") return fetchNepseTradingDataset(req, signal);
  throw new Error(`no real adapter for source ${sourceId}`);
}
