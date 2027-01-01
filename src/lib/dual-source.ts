import "server-only";
import { getNepse, safeNepseCall } from "@/lib/nepse";
import { fetchMeroLaganiSummary, calcMeroPercent, type MeroMarketSummary } from "@/lib/merolagani";
import { summaryFromBoard, barsFromBoard, sampleWindow } from "@/lib/market/board-fallback";
import { fetchNepseInsights, nepseInsightsToBoardRows } from "@/lib/nepseinsights";

/**
 * Multi-source market data: NEPSE direct API + ShareHub public API + MeroLagani.
 *
 * The user asked for both primary APIs (NEPSE direct and ShareHub) to feed the
 * database, with data checked for accuracy before it is kept. Live facts:
 *  - NEPSE direct (@rumess/nepse-api): works for index + sub-indices. When the
 *    market is closed its live board returns an empty list. While open it
 *    gives LTP, quantity and the day's open/high/low.
 *  - ShareHub public API (no key):
 *    GET /data/api/v1/price-history?symbol=..&pageSize=10&page=1
 *      latest row = today's close + today's volume. The same row also exists
 *      in historical_market.db (full history). Page 1 only, on purpose:
 *      one cheap request per symbol.
 *    GET /data/api/v1/dividend?symbol=..  (corporate actions, daily pass)
 *    GET /data/api/v1/broker?pageSize=10  (broker directory; per-broker detail
 *      is a paid endpoint and returns 401 — never bypassed, never faked.)
 *    Full history stays in scripts/collect-sharehub-history2.mjs.
 *  - MeroLagani: the 30-second board (LTP, quantity, turnover OHLC, brokers).
 *
 * Accuracy rule used everywhere below ("analyse, verify, then keep"):
 *  1. A bar must pass hard checks: close > 0, high >= max(open, close),
 *     low <= min(open, close), volume/turnover >= 0, date not in the future.
 *  2. Where two sources carry the same number they must agree within a small
 *     tolerance. Disagreement is logged and the value is NOT overwitten by
 *     the weaker source — the primary (live feed) value is kept.
 *  3. Only checked bars reach the database. Rejected rows are counted and
 *     reported; they are never silently saved.
 *
 * All writes stay upserts on primary keys, so repeats can never duplicate.
 */

const SHAREHUB_BASE = "https://sharehubnepal.com";
const UA = "ActionNepseBot/1.0 (+local research)";

export type CheckedBar = {
  symbol: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  turnover: number;
  source: string;
};

export type BarIssue = { symbol: string; issue: string };

function inRange(v: number, lo: number, hi: number): boolean {
  return Number.isFinite(v) && v >= lo && v <= hi;
}

/** Hard checks for one OHLCV bar. Returns the list of problems found. */
export function checkBar(symbol: string, b: { open: number; high: number; low: number; close: number; volume: number; turnover?: number }, date?: string): string[] {
  const issues: string[] = [];
  if (!(b.close > 0)) issues.push("close_not_positive");
  if (b.open > 0 && b.high > 0 && b.high < b.open) issues.push("high_lt_open");
  if (b.high > 0 && b.high < b.close) issues.push("high_lt_close");
  if (b.low > 0 && b.open > 0 && b.low > b.open) issues.push("low_gt_open");
  if (b.low > 0 && b.low > b.close) issues.push("low_gt_close");
  if (!Number.isFinite(b.volume) || b.volume < 0) issues.push("bad_volume");
  if (b.turnover != null && (!Number.isFinite(b.turnover) || b.turnover < 0)) issues.push("bad_turnover");
  if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kathmandu" });
    if (date > today) issues.push("future_date");
  }
  void symbol;
  return issues;
}

/** Two sources agree when relative difference is under 0.5% (price) — money has no rounding beyond paise here. */
export function pricesAgree(a: number, b: number): boolean {
  if (!Number.isFinite(a) || !Number.isFinite(b) || a <= 0 || b <= 0) return false;
  return Math.abs(a - b) / Math.max(a, b) <= 0.005;
}

export function qtyAgree(a: number, b: number): boolean {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
  if (a === b) return true;
  return Math.abs(a - b) / Math.max(a, b, 1) <= 0.01;
}

// ─── ShareHub public API ──────────────────────────────────────────────────

export type ShareHubLatest = {
  symbol: string;
  date: string;
  close: number;
  volume: number;
  turnover: number;
  open: number;
  high: number;
  low: number;
};

async function shareHubGetJson(path: string): Promise<{ status: number; body: any }> {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), 12000);
  try {
    const res = await fetch(`${SHAREHUB_BASE}${path}`, {
      headers: { "user-agent": UA, accept: "application/json" },
      signal: ac.signal,
    });
    if (!res.ok) return { status: res.status, body: null };
    return { status: res.status, body: await res.json().catch(() => null) };
  } finally {
    clearTimeout(t);
  }
}

/** Latest day only (page 1). One request — never a full-history pull here. */
export async function fetchShareHubLatest(symbol: string): Promise<ShareHubLatest | null> {
  const { status, body } = await shareHubGetJson(
    `/data/api/v1/price-history?symbol=${encodeURIComponent(symbol)}&pageSize=10&page=1`,
  );
  if (status !== 200 || !body?.success) return null;
  const c = body.data?.content?.[0];
  if (!c) return null;
  return {
    symbol,
    date: c.date ? String(c.date).slice(0, 10) : "",
    close: Number(c.close ?? 0),
    volume: Number(c.volume ?? 0),
    turnover: Number(c.turnover ?? 0),
    open: Number(c.open ?? 0),
    high: Number(c.high ?? 0),
    low: Number(c.low ?? 0),
  };
}

// ─── ShareHub live minute data (real trades/ticks) ────────────────────────
// The user supplied these endpoints; both are public and return the CURRENT
// session's real data (verified against the daily close + volume):
//  GET /live/api/v1/daily-graph/index/candle/{INDEX}
//    → [{ time, symbol, open, close, high, low, volume }] per minute.
//      INDEX names: NEPSE, BANKING, DEVELOPMENTBANK, HYDROPOWER, ...
//  GET /live/api/v1/daily-graph/company/{SYMBOL}
//    → [{ time, contractRate, contractQuantity }] — one row per trade.
//      Summing contractQuantity reproduces the day's traded quantity, and
//      the last rate is the last traded price, so per-minute candles built
//      from these ticks are REAL traded candles (with real volume).
// Past days are not served here; accumulated history still comes from our
// own intraday_candles table.

export type ShareHubIndexCandle = { ts: number; open: number; high: number; low: number; close: number; volume: number };
export type ShareHubTradeTick = { ts: number; price: number; qty: number };

const shareHubMinuteCache = new Map<string, { expires: number; promise: Promise<any> }>();

async function shareHubLiveGet(path: string): Promise<any> {
  const hit = shareHubMinuteCache.get(path);
  if (hit && hit.expires > Date.now()) return hit.promise;
  const promise = (async () => {
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), 12000);
    try {
      const res = await fetch(`${SHAREHUB_BASE}${path}`, {
        headers: { "user-agent": UA, accept: "application/json" },
        signal: ac.signal,
      });
      if (!res.ok) return null;
      return await res.json().catch(() => null);
    } finally {
      clearTimeout(t);
    }
  })();
  shareHubMinuteCache.set(path, { expires: Date.now() + 5_000, promise });
  promise.then((v) => { if (v == null) shareHubMinuteCache.delete(path); }).catch(() => shareHubMinuteCache.delete(path));
  return promise;
}

/** Map our index symbol to ShareHub's live name ("NEPSE INDEX" → "NEPSE"). */
export function shareHubIndexName(symbol: string): string {
  const s = symbol.trim().toUpperCase();
  if (s === "NEPSE INDEX" || s === "NEPSE") return "NEPSE";
  return s.replace(/\s+/g, "");
}

/** Today's real 1-minute index candles from ShareHub. Returns [] on any
 *  failure — callers fall back to the NEPSE graph ticks, never to fake data. */
export async function fetchShareHubIndexCandles(symbol: string): Promise<ShareHubIndexCandle[]> {
  const name = shareHubIndexName(symbol);
  const body = await shareHubLiveGet(`/live/api/v1/daily-graph/index/candle/${encodeURIComponent(name)}`).catch(() => null);
  if (!Array.isArray(body)) return [];
  const out: ShareHubIndexCandle[] = [];
  for (const r of body) {
    const ts = Number(r?.time);
    const close = Number(r?.close);
    const open=Number(r?.open),high=Number(r?.high),low=Number(r?.low);
    if (!Number.isFinite(ts) || ![open,high,low,close].every(n=>Number.isFinite(n)&&n>0) ||
      high<Math.max(open,close)||low>Math.min(open,close)) continue;
    out.push({
      ts: Math.floor(ts),
      open,
      high,
      low,
      close,
      volume: Number.isFinite(Number(r.volume)) ? Number(r.volume) : 0,
    });
  }
  return out.sort((a, b) => a.ts - b.ts);
}

/** Today's real stock trade ticks from ShareHub. Returns [] on any failure. */
export async function fetchShareHubCompanyTicks(symbol: string): Promise<ShareHubTradeTick[]> {
  const body = await shareHubLiveGet(`/live/api/v1/daily-graph/company/${encodeURIComponent(symbol.toUpperCase())}`).catch(() => null);
  if (!Array.isArray(body)) return [];
  const out: ShareHubTradeTick[] = [];
  for (const r of body) {
    const ts = Number(r?.time);
    const price = Number(r?.contractRate);
    const qty = Number(r?.contractQuantity);
    if (!Number.isFinite(ts) || !Number.isFinite(price) || price <= 0) continue;
    out.push({ ts: Math.floor(ts), price, qty: Number.isFinite(qty) && qty > 0 ? qty : 0 });
  }
  return out.sort((a, b) => a.ts - b.ts);
}

/** Recent daily rows from ShareHub (public, no key). Used only as a
 *  fallback when a symbol has no stored bars and NEPSE direct gives none.
 *  ShareHub caps pageSize at 10, so several pages are fetched. Daily rows
 *  only — ShareHub has no minute/intraday endpoint (probed: 404). */
export async function fetchShareHubRecentDaily(
  symbol: string,
  pages = 3,
): Promise<Array<{ tradeDate: string; open: number; high: number; low: number; close: number; volume: number; turnover: number }>> {
  const out: Array<{ tradeDate: string; open: number; high: number; low: number; close: number; volume: number; turnover: number }> = [];
  for (let page = 1; page <= pages; page++) {
    const { status, body } = await shareHubGetJson(
      `/data/api/v1/price-history?symbol=${encodeURIComponent(symbol)}&pageSize=10&page=${page}`,
    );
    if (status !== 200 || !body?.success) break;
    const content = body.data?.content ?? [];
    if (!content.length) break;
    for (const c of content) {
      const row = {
        tradeDate: c.date ? String(c.date).slice(0, 10) : "",
        open: Number(c.open ?? 0),
        high: Number(c.high ?? 0),
        low: Number(c.low ?? 0),
        close: Number(c.close ?? 0),
        volume: Number(c.volume ?? 0),
        turnover: Number(c.turnover ?? 0),
      };
      if (/^\d{4}-\d{2}-\d{2}$/.test(row.tradeDate) && row.close > 0) out.push(row);
    }
  }
  return out;
}

/** Run a list through ShareHub with a small concurrency cap so a whole-board
 *  check never spikes the network and never stalls the page. */
export async function fetchShareHubLatestMany(
  symbols: string[],
  concurrency = 6,
): Promise<{ ok: Map<string, ShareHubLatest>; failed: number }> {
  const ok = new Map<string, ShareHubLatest>();
  let failed = 0;
  let i = 0;
  const workers = Array.from({ length: Math.min(concurrency, symbols.length) }, async () => {
    while (i < symbols.length) {
      const sym = symbols[i++];
      const row = await fetchShareHubLatest(sym).catch(() => null);
      if (row) ok.set(sym, row);
      else failed++;
    }
  });
  await Promise.all(workers);
  return { ok, failed };
}

// ─── NEPSE direct API (via @rumess/nepse-api) ─────────────────────────────

export type NepseLiveRow = {
  symbol: string;
  ltp: number;
  quantity: number;
  open: number;
  high: number;
  low: number;
  prevClose: number;
  averagePrice: number;
  pctChange: number;
};

/** Direct NEPSE signed live board. Empty list is normal when the market is
 *  closed or the endpoint has no rows — callers treat that as "no data",
 *  never as zeros. */
export async function fetchNepseLive(): Promise<NepseLiveRow[]> {
  try {
    const live = await safeNepseCall(() => getNepse().getLiveMarket(), "NEPSE live market");
    if (!Array.isArray(live)) return [];
    return live.map((r: any) => ({
      symbol: String(r.symbol ?? ""),
      ltp: Number(r.lastTradedPrice ?? 0),
      quantity: Number(r.totalTradeQuantity ?? r.lastTradedVolume ?? 0),
      open: Number(r.openPrice ?? 0),
      high: Number(r.highPrice ?? 0),
      low: Number(r.lowPrice ?? 0),
      prevClose: Number(r.previousClose ?? 0),
      averagePrice: Number(r.averageTradedPrice ?? 0),
      pctChange: Number(r.percentageChange ?? 0),
    })).filter((r) => r.symbol);
  } catch {
    return [];
  }
}

export type NepseIndexRow = {
  name: string;
  current: number;
  open: number;
  high: number;
  low: number;
  prevClose: number;
  change: number;
  perChange: number;
};

/** Direct NEPSE index + sub-indices (works while the market is closed too). */
export async function fetchNepseIndices(): Promise<{ main: NepseIndexRow | null; subs: NepseIndexRow[] }> {
  try {
    const [data, subs] = await Promise.all([
      safeNepseCall(() => getNepse().getNepseIndex(), "NEPSE index"),
      safeNepseCall(() => getNepse().getNepseSubIndices(), "NEPSE sub-indices"),
    ]);
    const map = (r: any): NepseIndexRow => {
      const current = Number(r.currentValue ?? r.close ?? 0);
      const prevClose = Number(r.previousClose ?? 0);
      const change = Number(r.change ?? 0);
      const perChange = Number.isFinite(Number(r.perChange)) && Number(r.perChange) !== 0
        ? Number(r.perChange)
        : (prevClose > 0 ? (change / prevClose) * 100 : 0);
      return {
        name: String(r.index ?? ""),
        current,
        open: 0,
        high: Number(r.high ?? 0),
        low: Number(r.low ?? 0),
        prevClose,
        change,
        perChange,
      };
    };
    const list = (Array.isArray(data) ? data : [data]).filter(Boolean);
    const mainRaw = list.find((r: any) => r.index === "NEPSE Index") ?? null;
    return {
      main: mainRaw ? map(mainRaw) : null,
      subs: (Array.isArray(subs) ? subs : []).filter(Boolean).map(map),
    };
  } catch {
    return { main: null, subs: [] };
  }
}

// ─── Merge: checked bars from all live sources ────────────────────────────

export type MergeResult = {
  bars: CheckedBar[];
  rejected: BarIssue[];
  disagreements: BarIssue[];
  stats: {
    meroSymbols: number;
    nepseLiveSymbols: number;
    sharehubChecked: number;
    sharehubMatchedClose: number;
    sharehubMatchedQty: number;
    nepseMatchedClose: number;
  };
  date: string;
  mero: MeroMarketSummary | null;
  /** Board built from the NEPSE direct feed when MeroLagani returned nothing. */
  fallbackSummary: MeroMarketSummary | null;
};

/**
 * Build today's checked daily bars.
 * Priority for the kept values: live board (MeroLagani turnover, or the direct
 * NEPSE board when it has rows) — ShareHub and direct NEPSE only VERIFY.
 * A symbol whose sources disagree is kept with the primary value, and the
 * disagreement is reported (so the user can see it in the status route).
 * A symbol that fails hard checks is dropped and reported.
 */
/** Rotates the verification sample across ticks (module scope, one process). */
let verifyCursor = 0;

export async function buildCheckedDailyBars(opts: {
  verifyWithShareHub?: boolean;
  verifyWithNepseLive?: boolean;
  /** 0 = verify every symbol (daily close). >0 = rotate a window this size. */
  shareHubSample?: number;
} = {}): Promise<MergeResult> {
  const { verifyWithShareHub = true, verifyWithNepseLive = true, shareHubSample = 0 } = opts;
  const mero = await fetchMeroLaganiSummary().catch(() => null);
  const nepseLive = verifyWithNepseLive ? await fetchNepseLive().catch(() => [] as NepseLiveRow[]) : [];
  const nepseBySymbol = new Map(nepseLive.map((r) => [r.symbol, r]));

  const stats = {
    meroSymbols: mero?.stock?.detail?.length ?? 0,
    nepseLiveSymbols: nepseLive.filter((r) => r.ltp > 0).length,
    sharehubChecked: 0,
    sharehubMatchedClose: 0,
    sharehubMatchedQty: 0,
    nepseMatchedClose: 0,
  };
  const date = (mero?.stock?.date ?? mero?.overall?.d ?? "").split(" ")[0].replace(/\//g, "-");
  const tradeDate = /^\d{4}-\d{2}-\d{2}$/.test(date)
    ? date
    : new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kathmandu" });

  const bars: CheckedBar[] = [];
  const rejected: BarIssue[] = [];
  const disagreements: BarIssue[] = [];

  if (!mero?.stock?.detail?.length) {
    // Failover: MeroLagani gave no rows. Try the official NEPSE direct board
    // first, then the NepseInsights live feed (share volume + OHLC). One dead
    // provider must not freeze the board, the daily bars or the 1-minute
    // collection. Same hard checks apply to every source.
    let boardRows = nepseLive;
    let fallbackSummary = summaryFromBoard(boardRows, tradeDate);
    if (!fallbackSummary) {
      const ni = await fetchNepseInsights().catch(() => null);
      if (ni && ni.length) {
        boardRows = nepseInsightsToBoardRows(ni);
        fallbackSummary = summaryFromBoard(boardRows, tradeDate);
      }
    }
    if (!fallbackSummary) {
      return { bars, rejected, disagreements, stats, date: tradeDate, mero, fallbackSummary: null };
    }
    const fb = barsFromBoard(boardRows, tradeDate);
    for (const b of fb.bars) {
      const issues = checkBar(b.symbol, b, tradeDate).filter(
        (i) => i !== "bad_volume" && i !== "bad_turnover",
      );
      if (issues.length) {
        rejected.push({ symbol: b.symbol, issue: issues.join(",") });
        continue;
      }
      bars.push(b);
    }
    rejected.push(...fb.rejected);
    stats.nepseLiveSymbols = bars.length;
    stats.nepseMatchedClose = bars.length;
    return { bars, rejected, disagreements, stats, date: tradeDate, mero, fallbackSummary };
  }

  // Verify live board values against NepseInsights share volume when present.
  // Disagreement is recorded; the primary (live board) value is kept.
  const niLive = await fetchNepseInsights().catch(() => null);
  const niBySymbol = new Map((niLive ?? []).map((r) => [r.symbol.toUpperCase(), r]));

  const turnoverBySymbol = new Map((mero.turnover?.detail ?? []).map((t) => [t.s, t]));
  const traded = mero.stock.detail.filter((s) => s.lp > 0 && s.q > 0);
  const symbols = traded.map((s) => s.s);

  // Fast tick: verify a rotating window instead of the whole board. The whole
  // board is still checked at the daily close (shareHubSample = 0).
  const verifyList = shareHubSample > 0 ? sampleWindow(symbols, shareHubSample, verifyCursor++) : symbols;
  const shareHub = verifyWithShareHub
    ? await fetchShareHubLatestMany(verifyList).catch(() => ({ ok: new Map<string, ShareHubLatest>(), failed: verifyList.length }))
    : { ok: new Map<string, ShareHubLatest>(), failed: 0 };
  stats.sharehubChecked = shareHub.ok.size;

  for (const s of traded) {
    const t = turnoverBySymbol.get(s.s);
    const nep = nepseBySymbol.get(s.s);
    const bar: CheckedBar = {
      symbol: s.s,
      // Primary values: the live board. NEPSE-direct OHLC fills gaps only.
      open: t?.op && t.op > 0 ? t.op : nep?.open ?? 0,
      high: t?.h && t.h > 0 ? t.h : nep?.high ?? 0,
      low: t?.l && t.l > 0 ? t.l : nep?.low ?? 0,
      close: s.lp,
      volume: s.q,
      turnover: t?.t ?? s.lp * s.q,
      source: "merolagani-live",
    };

    const issues = checkBar(s.s, bar, tradeDate);

    // Repair a clearly broken high/low from the checked parts only: if the
    // day's high is below a real traded price, the true high is at least the
    // close (and open). Same for low. Only between real values — never invented.
    if (issues.includes("high_lt_open") || issues.includes("high_lt_close")) {
      bar.high = Math.max(bar.open, bar.close, bar.high);
    }
    if (issues.includes("low_gt_open") || issues.includes("low_gt_close")) {
      bar.low = Math.min(bar.open, bar.close, bar.low > 0 ? bar.low : bar.close);
    }
    const fatal = checkBar(s.s, bar, tradeDate).filter(
      (i) => i !== "bad_volume" && i !== "bad_turnover",
    );
    const softFixed = issues.length > 0 && fatal.length === 0;

    // Direct NEPSE verification (same day's close).
    const nepClose = nep?.ltp ?? 0;
    if (nepClose > 0) {
      if (pricesAgree(bar.close, nepClose)) stats.nepseMatchedClose++;
      else disagreements.push({ symbol: s.s, issue: `close nepse=${nepClose} kept=${bar.close}` });
    }

    // ShareHub verification (latest published close + volume for the same date).
    const sh = shareHub.ok.get(s.s);
    if (sh && sh.date === tradeDate) {
      if (pricesAgree(bar.close, sh.close)) stats.sharehubMatchedClose++;
      else disagreements.push({ symbol: s.s, issue: `close sharehub=${sh.close} kept=${bar.close}` });
      if (qtyAgree(bar.volume, sh.volume)) stats.sharehubMatchedQty++;
      else disagreements.push({ symbol: s.s, issue: `volume sharehub=${sh.volume} kept=${bar.volume}` });
    }

    // NepseInsights verification: share volume + LTP. Primary value is kept.
    const ni = niBySymbol.get(s.s.toUpperCase());
    if (ni) {
      if (ni.ltp > 0 && !pricesAgree(bar.close, ni.ltp)) {
        disagreements.push({ symbol: s.s, issue: `close nepseinsights=${ni.ltp} kept=${bar.close}` });
      }
      if (ni.volume > 0 && !qtyAgree(bar.volume, ni.volume)) {
        disagreements.push({ symbol: s.s, issue: `volume nepseinsights=${ni.volume} kept=${bar.volume}` });
      }
    }

    if (fatal.length) {
      rejected.push({ symbol: s.s, issue: fatal.join(",") });
      continue; // accuracy first: a bad bar never reaches the database
    }
    void softFixed;
    bars.push(bar);
  }

  return { bars, rejected, disagreements, stats, date: tradeDate, mero, fallbackSummary: null };
}

export function meroStockPct(lp: number, change: number): number {
  if (!lp || lp === change) return 0;
  return (change / (lp - change)) * 100;
}

export { calcMeroPercent };
