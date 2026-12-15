/**
 * Historical backtesting for the Accumulation & Distribution engine.
 *
 * Walk-forward, no look-ahead: a decision at session T uses only rows
 * dated <= T. Scoring parameters are fixed BEFORE the out-of-sample
 * window; the train/validation/out-of-sample split is by date, and
 * out-of-sample results are reported separately.
 *
 * Nothing here invents performance. When verified history is too
 * short, the verdict is BACKTEST PENDING with the missing data named.
 *
 * Entry/exit uses daily closes. Forward return is measured from the
 * decision-day close to the close H sessions later, minus a round-trip
 * cost estimate (brokerage + spread proxy). Labels are directional:
 * an ACCUMULATION decision "wins" when the forward return is positive.
 */

import {
  aggregateBySession,
  participationBalance,
  scoreStock,
  priceVolumeConfirm,
  type BrokerRow,
  type OhlcBar,
} from "./engine";

export type BacktestParams = {
  horizonSessions: number;
  roundTripCostPct: number;
  minTrainSessions: number;
  minValidationSessions: number;
  minOutOfSampleSessions: number;
};

export const DEFAULT_BACKTEST_PARAMS: BacktestParams = {
  horizonSessions: 5,
  roundTripCostPct: 0.6,
  minTrainSessions: 20,
  minValidationSessions: 10,
  minOutOfSampleSessions: 10,
};

export type Regime = "uptrend" | "downtrend" | "sideways";

export type TradeOutcome = {
  symbol: string;
  decisionDate: string;
  direction: "ACCUMULATION" | "DISTRIBUTION";
  score: number;
  entryClose: number;
  exitClose: number;
  forwardReturnPct: number;
  netReturnPct: number;
  win: boolean;
  regime: Regime;
  split: "train" | "validation" | "out-of-sample";
};

export type BacktestReport = {
  status: "valid" | "pending";
  verdict: "validated" | "backtest pending" | "rejected";
  missing: string[];
  params: BacktestParams;
  splits: {
    train: { sessions: number; samples: number };
    validation: { sessions: number; samples: number };
    outOfSample: { sessions: number; samples: number };
  };
  outOfSample: {
    samples: number;
    winRatePct: number | null;
    avgReturnPct: number | null;
    maxDrawdownPct: number | null;
    falsePositiveRatePct: number | null;
    byRegime: Record<Regime, { samples: number; winRatePct: number | null; avgReturnPct: number | null }>;
  };
  computedAt: number;
  analysisVersion: string;
};

function regimeOf(closes: number[]): Regime {
  if (closes.length < 10) return "sideways";
  const first = closes[closes.length - 10];
  const last = closes[closes.length - 1];
  const drift = first > 0 ? ((last - first) / first) * 100 : 0;
  if (drift >= 1) return "uptrend";
  if (drift <= -1) return "downtrend";
  return "sideways";
}

function maxDrawdownPct(returns: number[]): number | null {
  if (!returns.length) return null;
  let equity = 100;
  let peak = 100;
  let worst = 0;
  for (const r of returns) {
    equity *= 1 + r / 100;
    peak = Math.max(peak, equity);
    worst = Math.min(worst, ((equity - peak) / peak) * 100);
  }
  return Math.round(worst * 100) / 100;
}

/**
 * Run the walk-forward backtest over supplied verified rows.
 * `barsBySymbol` must be daily closes aligned to the same sessions.
 */
export function runBacktest(
  rows: BrokerRow[],
  barsBySymbol: Map<string, OhlcBar[]>,
  params: BacktestParams = DEFAULT_BACKTEST_PARAMS,
  analysisVersion = "accdist-v1",
): BacktestReport {
  const dates = [...new Set(rows.map((r) => r.tradeDate))].sort();
  const missing: string[] = [];
  const total = dates.length;
  const needed = params.minTrainSessions + params.minValidationSessions + params.minOutOfSampleSessions + params.horizonSessions;
  if (total < needed) {
    missing.push(`verified broker sessions: have ${total}, need at least ${needed} (train ${params.minTrainSessions} + validation ${params.minValidationSessions} + out-of-sample ${params.minOutOfSampleSessions} + horizon ${params.horizonSessions})`);
  }
  if (!barsBySymbol.size) missing.push("daily price history (stock_daily_ohlcv) is empty");

  const splitAt = {
    trainEnd: Math.floor(total * 0.6),
    valEnd: Math.floor(total * 0.8),
  };
  const splitOf = (date: string): TradeOutcome["split"] => {
    const i = dates.indexOf(date);
    if (i < splitAt.trainEnd) return "train";
    if (i < splitAt.valEnd) return "validation";
    return "out-of-sample";
  };

  const symbols = [...new Set(rows.map((r) => r.stockSymbol))];
  const outcomes: TradeOutcome[] = [];

  for (const sym of symbols) {
    const bars = barsBySymbol.get(sym) ?? [];
    const closeByDate = new Map(bars.map((b) => [b.tradeDate, b.close]));
    const closesAsc = bars.filter((b) => b.close != null).map((b) => b.close as number);
    // History available at decision time T: sessions <= T only.
    for (let t = 0; t < dates.length; t++) {
      const decisionDate = dates[t];
      const exitDate = dates[t + params.horizonSessions];
      if (!exitDate) continue;
      const windowRows = rows.filter((r) => r.stockSymbol === sym && r.tradeDate <= decisionDate);
      const lastWindow = windowRows.filter((r) => dates.indexOf(r.tradeDate) >= t - 6);
      const sessions = aggregateBySession(lastWindow, sym).filter((s) => dates.indexOf(s.date) <= t);
      if (sessions.length < 3) continue;
      const net = sessions.reduce((s, x) => s + x.netQty, 0);
      const direction = net < 0 ? "DISTRIBUTION" : "ACCUMULATION";
      const winBars = bars.filter((b) => b.tradeDate <= decisionDate).slice(-15);
      const pv = priceVolumeConfirm(winBars, direction, sessions.map((s) => s.date));
      const a = scoreStock({
        symbol: sym,
        sessions,
        direction,
        pv,
        sector: { status: "unavailable", sector: null, sectorChangePct: null, relativeStrengthPct: null, note: "" },
        participation: participationBalance(sessions),
        marketChangePct: null,
        hasBacktest: false,
        latestIsStale: false,
      });
      if (!a.qualified) continue;
      const entry = closeByDate.get(decisionDate);
      const exit = closeByDate.get(exitDate);
      if (entry == null || exit == null || entry <= 0) continue;
      const raw = ((exit - entry) / entry) * 100;
      const forward = direction === "ACCUMULATION" ? raw : -raw;
      const netRet = Math.round((forward - params.roundTripCostPct) * 100) / 100;
      outcomes.push({
        symbol: sym,
        decisionDate,
        direction,
        score: a.score.total,
        entryClose: entry,
        exitClose: exit,
        forwardReturnPct: Math.round(forward * 100) / 100,
        netReturnPct: netRet,
        win: netRet > 0,
        regime: regimeOf(closesAsc.slice(0, Math.max(0, bars.findIndex((b) => b.tradeDate === decisionDate)))),
        split: splitOf(decisionDate),
      });
    }
  }

  const oos = outcomes.filter((o) => o.split === "out-of-sample");
  const stats = (list: TradeOutcome[]) => ({
    samples: list.length,
    winRatePct: list.length ? Math.round((list.filter((o) => o.win).length / list.length) * 10000) / 100 : null,
    avgReturnPct: list.length ? Math.round((list.reduce((s, o) => s + o.netReturnPct, 0) / list.length) * 100) / 100 : null,
  });
  const byRegime = {} as BacktestReport["outOfSample"]["byRegime"];
  (["uptrend", "downtrend", "sideways"] as Regime[]).forEach((rg) => {
    byRegime[rg] = stats(oos.filter((o) => o.regime === rg));
  });

  const oosStats = stats(oos);
  const verdict: BacktestReport["verdict"] =
    missing.length > 0 || oos.length < 30
      ? "backtest pending"
      : oosStats.winRatePct != null && oosStats.winRatePct >= 55 && (oosStats.avgReturnPct ?? -1) > 0
        ? "validated"
        : "rejected";
  if (verdict === "backtest pending" && oos.length < 30) {
    missing.push(`out-of-sample qualified samples: have ${oos.length}, need at least 30`);
  }

  return {
    status: verdict === "backtest pending" ? "pending" : "valid",
    verdict,
    missing,
    params,
    splits: {
      train: { sessions: Math.max(0, Math.min(splitAt.trainEnd, total)), samples: outcomes.filter((o) => o.split === "train").length },
      validation: { sessions: Math.max(0, splitAt.valEnd - splitAt.trainEnd), samples: outcomes.filter((o) => o.split === "validation").length },
      outOfSample: { sessions: Math.max(0, total - splitAt.valEnd), samples: oos.length },
    },
    outOfSample: {
      samples: oos.length,
      winRatePct: oosStats.winRatePct,
      avgReturnPct: oosStats.avgReturnPct,
      maxDrawdownPct: maxDrawdownPct(oos.map((o) => o.netReturnPct)),
      falsePositiveRatePct: oos.length ? Math.round(((oos.length - oos.filter((o) => o.win).length) / oos.length) * 10000) / 100 : null,
      byRegime,
    },
    computedAt: Date.now(),
    analysisVersion,
  };
}

/** Latest stored verdict, cached in broker_flow_cache (section "accdist-backtest").
 *  Returns null when no backtest has run or data is still pending. */
export async function latestBacktestVerdict(): Promise<{ verdict: string; report: BacktestReport } | null> {
  try {
    const { getBrokerFlowCache } = await import("@/lib/db");
    const cached = (await getBrokerFlowCache("latest", "accdist-backtest")) as BacktestReport | null;
    if (!cached) return null;
    return { verdict: cached.verdict, report: cached };
  } catch {
    return null;
  }
}

/** Run + cache. Called by the backtest API on demand. */
export async function refreshBacktest(): Promise<BacktestReport> {
  const [{ getBrokerAggRange, getBrokerFlowCache, saveBrokerFlowCache }, { getDailyBarsList }] = await Promise.all([
    import("@/lib/db"),
    import("./store"),
  ]);
  void getBrokerFlowCache;
  const all = await getBrokerAggRange("0000-01-01", "9999-12-31").catch(() => []);
  const symbols = [...new Set(all.map((r) => r.stockSymbol))];
  const barsBySymbol = new Map<string, OhlcBar[]>();
  for (const sym of symbols.slice(0, 200)) {
    const bars = await getDailyBarsList(sym, 1500).catch(() => []);
    barsBySymbol.set(sym, bars.map((b) => ({ tradeDate: b.tradeDate, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume })));
  }
  const report = runBacktest(all, barsBySymbol);
  await saveBrokerFlowCache("latest", "accdist-backtest", report).catch(() => null);
  return report;
}
