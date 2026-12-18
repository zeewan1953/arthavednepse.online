/**
 * Accumulation & Distribution service layer.
 *
 * Atharv is the central data provider. This module asks Atharv for
 * datasets ("broker-stock-flow", "daily-bars", "indices") and never
 * talks to external websites itself. Stored data first; collection
 * happens only when the caller allows it and writes are enabled.
 *
 * Availability rule: if Atharv returns no verified rows for the
 * requested window, the result is PENDING DATA with the previous
 * verified result preserved. Missing values stay null, never 0.
 */

import "server-only";
import { requestData } from "@/lib/agent/intel/gateway";
import {
  getBrokerAggDates,
  getLatestBrokerAggDate,
  getStockSector,
  getSectorSymbols,
  getStockName,
  getAccumulationDecisions,
  saveAccumulationDecision,
  getIndexDaily,
  getDailyBarsList,
} from "@/lib/accumulation/store";
import {
  aggregateBySession,
  participationBalance,
  scoreStock,
  directionalBalanceBySymbol,
  priceVolumeConfirm,
  replayPhase,
  snapshotHash,
  lastSessions,
  periodSessions,
  ANALYSIS_VERSION,
  type AdPeriodKey,
  type BrokerRow,
  type OhlcBar,
  type SectorConfirm,
  type StockAnalysis,
  type SessionFlow,
} from "./engine";
import { latestBacktestVerdict } from "./backtest";
import { queryRows } from "@/lib/charting/store";

export const AD_DATASET = "broker-stock-flow";

export type TopListParams = {
  direction: "ACCUMULATION" | "DISTRIBUTION";
  period: AdPeriodKey;
  limit?: number;
};

export type TopItem = {
  symbol: string;
  companyName: string | null;
  sector: string | null;
  score: number;
  scoreBand: string;
  confidence: number;
  status: string;
  qualified: boolean;
  phase: string;
  phaseStart: string | null;
  phaseDurationSessions: number;
  confirmations: number;
  netQty: number;
  netAmt: number;
  balance: number | null;
  grossBuyQty: number;
  grossSellQty: number;
  priceChangePct: number | null;
  volumeRatio: number | null;
  /** Plain why-not-qualified labels (empty when qualified). */
  rejectReasons: string[];
  spark: Array<{ date: string; close: number | null; netQty: number }>;
};

export type TopListResult = {
  ok: boolean;
  direction: TopListParams["direction"];
  period: AdPeriodKey;
  items: TopItem[];
  /** Best non-qualified candidates by score, with plain reject reasons.
   *  Shown as "Closest — not qualified yet" so the panel is never blank
   *  when data exists but no stock passed every gate. */
  nearMiss: TopItem[];
  /** Sudden-spike symbols (kept for the watchlist line). */
  watchlist: Array<{ symbol: string; reason: string; score: number; status: string }>;
  latestVerifiedDate: string | null;
  dataTimestamp: number | null;
  freshness: string;
  periodNote: string;
  error: string | null;
};

const nptToday = () => new Date(Date.now() + (5 * 60 + 45) * 60_000).toISOString().slice(0, 10);

/** Atharv stored rows may use vendor column names. Normalize to the
 *  engine shape; unknown/missing quantities stay 0 only inside a row
 *  that exists, and stock/booker identity is never invented. */
function normalizeBrokerRows(data: unknown): BrokerRow[] {
  if (!Array.isArray(data)) return [];
  const out: BrokerRow[] = [];
  for (const raw of data as Array<Record<string, unknown>>) {
    const stock = String(raw.stockSymbol ?? raw.symbol ?? "");
    const broker = String(raw.brokerId ?? raw.brokerCode ?? "");
    const date = String(raw.tradeDate ?? raw.date ?? "");
    if (!stock || !broker || !date) continue;
    const num = (v: unknown) => {
      const n = Number(v);
      return Number.isFinite(n) ? n : 0;
    };
    out.push({
      tradeDate: date,
      stockSymbol: stock.toUpperCase(),
      brokerId: broker,
      buyQty: num(raw.buyQty),
      sellQty: num(raw.sellQty),
      buyAmt: num(raw.buyAmt),
      sellAmt: num(raw.sellAmt),
    });
  }
  return out;
}

async function fetchBrokerRows(days: number): Promise<{ rows: BrokerRow[]; latest: string | null; fresh: boolean; error: string | null }> {
  const to = nptToday();
  const r = await requestData({
    dataset: AD_DATASET,
    days: Math.max(days + 10, 35),
    to,
    allowCollect: false,
  });
  const rows = (Array.isArray(r.data) ? r.data : []) as BrokerRow[];
  const latest = await getLatestBrokerAggDate().catch(() => null);
  return {
    rows,
    latest,
    fresh: r.freshness === "fresh",
    error: r.error,
  };
}

async function fetchBars(symbol: string): Promise<OhlcBar[]> {
  const r = await requestData({
    dataset: "daily-bars",
    symbol,
    days: 90,
    allowCollect: false,
  });
  const bySym = r.data && typeof r.data === "object" ? (r.data as Record<string, unknown[]>) : {};
  const arr = (bySym[symbol.toUpperCase()] ?? bySym[symbol] ?? []) as Array<Record<string, unknown>>;
  return arr.map((b) => ({
    tradeDate: String(b.tradeDate),
    open: b.open != null ? Number(b.open) : null,
    high: b.high != null ? Number(b.high) : null,
    low: b.low != null ? Number(b.low) : null,
    close: b.close != null ? Number(b.close) : null,
    volume: b.volume != null && Number(b.volume) > 0 ? Number(b.volume) : null,
  }));
}

async function marketChangePct(): Promise<number | null> {
  const rows = await getIndexDaily("NEPSE Index", 3).catch(() => []);
  if (rows.length < 2) return null;
  const last = rows[0];
  const prev = rows[1];
  if (!last?.close || !prev?.close) return null;
  return Math.round(((last.close - prev.close) / prev.close) * 10000) / 100;
}

function sectorConfirmFor(
  sector: string | null,
  stockChangePct: number | null,
  sectorChangePct: number | null,
): SectorConfirm {
  if (!sector || sectorChangePct == null) {
    return { status: "unavailable", sector, sectorChangePct: null, relativeStrengthPct: null, note: "Sector data unavailable." };
  }
  const rel = stockChangePct != null ? Math.round((stockChangePct - sectorChangePct) * 100) / 100 : null;
  let status: SectorConfirm["status"] = "neutral";
  if (sectorChangePct >= 0.3) status = "supports";
  else if (sectorChangePct <= -0.3) status = "conflicts";
  return { status, sector, sectorChangePct, relativeStrengthPct: rel, note: "" };
}

/** One stock analysis over the selected session window. */
export async function analyseStock(
  symbol: string,
  period: AdPeriodKey,
): Promise<{
  analysis: StockAnalysis | null;
  sessions: SessionFlow[];
  bars: OhlcBar[];
  latestDate: string | null;
  isStale: boolean;
  rows: BrokerRow[];
  longSessions: SessionFlow[];
  longRows: BrokerRow[];
}> {
  const n = periodSessions(period);
  const dates = await getBrokerAggDates(120).catch(() => [] as string[]);
  const ascending = [...dates].sort();
  const windowDates = lastSessions(ascending, Math.max(n, 1));
  const longDates = lastSessions(ascending, 60);
  const latest = ascending[ascending.length - 1] ?? null;
  const fromDate = longDates[0] ?? windowDates[0] ?? latest ?? nptToday();
  const rowsRes = await requestData({
    dataset: AD_DATASET,
    symbol,
    from: fromDate,
    to: nptToday(),
    days: 400,
    allowCollect: false,
  }).catch(() => null);
  const rows = normalizeBrokerRows(rowsRes?.data);
  // Keep only dates inside the session window.
  const win = new Set(windowDates);
  const scoped = rows.filter((r) => win.has(r.tradeDate));
  const sessions = aggregateBySession(scoped, symbol.toUpperCase());
  const longSet = new Set(longDates);
  const longScoped = rows.filter((r) => longSet.has(r.tradeDate));
  const longSessions = aggregateBySession(longScoped, symbol.toUpperCase());
  const bars = await fetchBars(symbol).catch(() => [] as OhlcBar[]);
  // Stock netQty is ~0 by market construction (floorsheet identity:
  // every buy has a seller), so its sign is meaningless here. The
  // detail direction comes from the broker-count balance lean.
  const pbWhole = participationBalance(sessions);
  const direction =
    pbWhole.lean === "sell-lean" ? "DISTRIBUTION" : pbWhole.lean === "buy-lean" ? "ACCUMULATION"
    : sessions.reduce((s, x) => s + x.netQty, 0) < 0 ? "DISTRIBUTION" : "ACCUMULATION";
  const pv = priceVolumeConfirm(bars, direction === "DISTRIBUTION" ? "DISTRIBUTION" : "ACCUMULATION", windowDates);
  const sectorRow = await getStockSector(symbol).catch(() => null);
  const sector = sectorConfirmFor(sectorRow?.sector ?? null, pv.priceChangePct, null);
  const hasBacktest = await latestBacktestVerdict().then((v) => v?.verdict === "validated").catch(() => false);
  const isStale = !latest || (rowsRes?.freshness !== "fresh" && latest < nptToday());
  const analysis = sessions.length
    ? scoreStock({
        symbol: symbol.toUpperCase(),
        sessions,
        direction: direction as "ACCUMULATION" | "DISTRIBUTION",
        pv,
        sector,
        participation: pbWhole,
        marketChangePct: await marketChangePct().catch(() => null),
        hasBacktest,
        latestIsStale: isStale,
      })
    : null;
  return { analysis, sessions, bars, latestDate: latest, isStale, rows: scoped, longSessions, longRows: longScoped };
}

/** Persist one daily decision for a stock, only for a new verified
 *  snapshot. Same snapshot → no duplicate row (dedupe in store). */
export async function persistStockDecision(
  symbol: string,
  period: AdPeriodKey,
  precomputed?: { analysis: StockAnalysis | null; sessions: SessionFlow[]; rows: BrokerRow[]; latestDate: string | null },
): Promise<boolean> {
  const { analysis, sessions, rows, latestDate } = precomputed ?? (await analyseStock(symbol, period));
  if (!analysis || !latestDate || !sessions.length) return false;
  const hash = snapshotHash(symbol.toUpperCase(), rows);
  const replay = replayPhase(sessions, analysis.direction);
  const last = replay.decisions[replay.decisions.length - 1];
  const decision = last?.decision ?? "INSUFFICIENT EVIDENCE";
  await saveAccumulationDecision({
    symbol: symbol.toUpperCase(),
    dataset: AD_DATASET,
    tradeDate: latestDate,
    snapshotHash: hash,
    analysisVersion: ANALYSIS_VERSION,
    direction: analysis.direction,
    score: analysis.score.total,
    confidence: analysis.confidence,
    status: analysis.status,
    grossBuyQty: analysis.grossBuyQty,
    grossSellQty: analysis.grossSellQty,
    netQty: analysis.netQty,
    persistenceDays: analysis.phaseInfo.phaseDurationSessions,
    confirmations: analysis.phaseInfo.confirmations,
    phaseStart: analysis.phaseInfo.phaseStart,
    priceConfirm: analysis.pv.price,
    volumeConfirm: analysis.pv.volume,
    sectorConfirm: analysis.sector.status,
    marketConfirm: analysis.marketChangePct == null ? "unavailable" : "available",
    decision,
    createdAt: Date.now(),
  }).catch(() => false);
  return true;
}

export async function getTopList(params: TopListParams): Promise<TopListResult> {
  const n = periodSessions(params.period);
  const limit = params.limit ?? 5;
  const dates = await getBrokerAggDates(120).catch(() => [] as string[]);
  const ascending = [...dates].sort();
  const windowDates = lastSessions(ascending, n);
  const latest = ascending[ascending.length - 1] ?? null;

  if (!windowDates.length) {
    return {
      ok: false, direction: params.direction, period: params.period,
      items: [], nearMiss: [], watchlist: [], latestVerifiedDate: latest, dataTimestamp: null,
      freshness: "missing",
      periodNote: `No verified broker sessions in the store yet.`,
      error: "PENDING DATA — no verified per-stock broker rows available.",
    };
  }

  const fromDate = windowDates[0];
  const rowsRes = await requestData({
    dataset: AD_DATASET,
    from: fromDate,
    to: nptToday(),
    days: 400,
    allowCollect: false,
  }).catch(() => null);
  const rows = normalizeBrokerRows(rowsRes?.data);
  const scoped = rows.filter((r) => windowDates.includes(r.tradeDate));
  if (!scoped.length) {
    return {
      ok: false, direction: params.direction, period: params.period,
      items: [], nearMiss: [], watchlist: [], latestVerifiedDate: latest, dataTimestamp: latest ? Date.parse(`${latest}T00:00:00Z`) : null,
      freshness: "missing",
      periodNote: `No verified broker rows for sessions ${windowDates.join(", ")}.`,
      error: "PENDING DATA — verified broker data has not arrived for the selected window.",
    };
  }

  const symbols = [...new Set(scoped.map((r) => r.stockSymbol))];
  // Fast pre-rank so the expensive price/sector scoring runs only for
  // the strongest candidates. IMPORTANT: rank by directional
  // broker-count balance, NOT by net/gross. Stock netQty is ~0 by
  // construction (every buy has a seller), so net/gross was ~0 for
  // every symbol and the slice(0, limit*6) cut was effectively
  // arbitrary order — strong candidates often never reached scoring,
  // which is why lists came back short or empty.
  const rankedAll = directionalBalanceBySymbol(scoped, params.direction);
  const wantCandidates = Math.max(limit * 3, 12);
  // Only ordinary stocks are analysed: mutual funds, debentures and bonds are
  // different instruments and were polluting both lists (e.g. ADBLD83,
  // NICFC, RBBF40, MMF1). Instrument type comes from the chart DB symbols
  // table (kind = stock | mutual_fund | debenture | index ...).
  const kindMap = new Map<string, string>();
  const nameMap = new Map<string, string>();
  try {
    const allSyms = [...new Set(scoped.map((r) => r.stockSymbol.toUpperCase()))];
    for (let i = 0; i < allSyms.length; i += 400) {
      const part = allSyms.slice(i, i + 400);
      const ph = part.map(() => "?").join(",");
      const rows = await queryRows(`SELECT symbol, kind, name FROM symbols WHERE symbol IN (${ph})`, part);
      for (const r of rows) {
        const sy = String(r.symbol).toUpperCase();
        kindMap.set(sy, String(r.kind ?? ""));
        if (r.name) nameMap.set(sy, String(r.name));
      }
    }
  } catch { /* symbols table unavailable: keep all candidates */ }
  const ordinary = rankedAll.filter((x) => {
    const k = kindMap.get(x.symbol.toUpperCase());
    if (!k) return true; // unknown kind: do not drop data
    return k === "stock";
  });
  const ranked = ordinary.slice(0, wantCandidates).map((x) => ({ sym: x.symbol }));
  const hasBacktest = await latestBacktestVerdict().then((v) => v?.verdict === "validated").catch(() => false);
  const mkt = await marketChangePct().catch(() => null);

  const scored: Array<{ a: StockAnalysis; spark: TopItem["spark"] }> = [];
  // Run the per-symbol lookups in small parallel batches (was sequential →
  // ~9-11s cold). Order of results is kept by collecting each batch in order.
  const BATCH = 8;
  for (let i = 0; i < ranked.length; i += BATCH) {
    const chunk = ranked.slice(i, i + BATCH);
    const part = await Promise.all(chunk.map(async ({ sym }): Promise<{ a: StockAnalysis; spark: TopItem["spark"] } | null> => {
      const sessions = aggregateBySession(scoped, sym);
      if (!sessions.length) return null;
      const bars = await fetchBars(sym).catch(() => [] as OhlcBar[]);
      const pv = priceVolumeConfirm(bars, params.direction, windowDates);
      const sectorRow = await getStockSector(sym).catch(() => null);
      const sector = sectorConfirmFor(sectorRow?.sector ?? null, pv.priceChangePct, null);
      const a = scoreStock({
        symbol: sym, sessions, direction: params.direction, pv, sector,
        participation: participationBalance(sessions),
        marketChangePct: mkt, hasBacktest, latestIsStale: false,
      });
      const closeByDate = new Map(bars.map((b) => [b.tradeDate, b.close]));
      const spark = sessions.map((s) => ({ date: s.date, close: closeByDate.get(s.date) ?? null, netQty: s.netQty }));
      return { a, spark };
    }));
    for (const x of part) if (x) scored.push(x);
  }

  const byScore = (x: { a: StockAnalysis }, y: { a: StockAnalysis }) => y.a.score.total - x.a.score.total;
  const qualified = scored.filter((x) => x.a.qualified).sort(byScore).slice(0, limit);
  const nearMissScored = scored.filter((x) => !x.a.qualified).sort(byScore).slice(0, Math.max(limit, 5));

  const toItem = async ({ a, spark }: { a: StockAnalysis; spark: TopItem["spark"] }): Promise<TopItem> => {
    const name = await getStockName(a.symbol).catch(() => null);
    const sectorRow = await getStockSector(a.symbol).catch(() => null);
    return {
      symbol: a.symbol,
      companyName: name ?? nameMap.get(a.symbol.toUpperCase()) ?? null,
      sector: sectorRow?.sector ?? null,
      score: a.score.total,
      scoreBand: a.scoreBand,
      confidence: a.confidence,
      status: a.status,
      qualified: a.qualified,
      phase: a.phase.phase,
      phaseStart: a.phaseInfo.phaseStart,
      phaseDurationSessions: a.phaseInfo.phaseDurationSessions,
      confirmations: a.phaseInfo.confirmations,
      netQty: a.netQty,
      netAmt: a.netAmt,
      balance: a.participation.balance,
      grossBuyQty: a.grossBuyQty,
      grossSellQty: a.grossSellQty,
      priceChangePct: a.pv.priceChangePct,
      volumeRatio: a.pv.volumeRatio,
      rejectReasons: a.rejectReasons,
      spark,
    };
  };

  const [items, nearMiss] = await Promise.all([
    Promise.all(qualified.map((q) => toItem(q))),
    Promise.all(nearMissScored.map((q) => toItem(q))),
  ]);

  const watchlist = scored
    .filter((x) => !x.a.qualified && x.a.phase.oneDaySpike)
    .sort((x, y) => y.a.score.total - x.a.score.total)
    .slice(0, 5)
    .map((x) => ({ symbol: x.a.symbol, reason: "Sudden spike — not sustained", score: x.a.score.total, status: x.a.status }));

  await Promise.all(qualified.map(async ({ a }) => {
    const symRows = scoped.filter((r) => r.stockSymbol === a.symbol);
    const symSessions = aggregateBySession(symRows, a.symbol);
    await persistStockDecision(a.symbol, params.period, {
      analysis: a,
      sessions: symSessions,
      rows: symRows,
      latestDate: latest,
    }).catch(() => false);
  }));

  return {
    ok: true,
    direction: params.direction,
    period: params.period,
    items,
    nearMiss,
    watchlist,
    latestVerifiedDate: latest,
    dataTimestamp: latest ? Date.parse(`${latest}T00:00:00Z`) : null,
    freshness: rowsRes?.freshness === "fresh" ? "fresh" : "stale",
    periodNote: `${windowDates.length} verified session(s): ${windowDates.join(", ")}`,
    error: null,
  };
}

export { getAccumulationDecisions, getDailyBarsList };
