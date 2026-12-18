/**
 * Stock Intelligence Detail data assembly.
 * Loads verified rows through Atharv (via service.ts) and computes:
 * overview, broker flow, sector, technicals, confirmation history.
 * Missing volume/indicators stay unavailable — never fabricated.
 */
import "server-only";
import { analyseStock } from "./service";
import {
  aggregateBrokerPeriod,
  topBuyers,
  topSellers,
  aggregateBySession,
  replayPhase,
  type BrokerRow,
  type OhlcBar,
} from "./engine";
import {
  getStockSector,
  getSectorSymbols,
  getBrokerAggDates,
  getAccumulationDecisions,
  getDailyBarsList,
  getIndexDaily,
} from "./store";
import { ema, sma, rsiSeries, macdSeries, type Bar } from "@/lib/charting/indicators";
import { latestBacktestVerdict } from "./backtest";
import { brokerFirstAnalysis } from "./brokerLab";

export type DetailPeriodKey = "today" | "3d" | "7d" | "15d" | "1m";

const toBars = (bars: OhlcBar[]): Bar[] =>
  bars
    .filter((b) => b.close != null)
    .map((b) => ({
      t: Math.floor(Date.parse(`${b.tradeDate}T00:00:00Z`) / 1000),
      o: b.open ?? b.close!,
      h: b.high ?? b.close!,
      l: b.low ?? b.close!,
      c: b.close!,
      v: b.volume ?? 0,
    }));

export async function getStockDetail(symbol: string, period: DetailPeriodKey) {
  const sym = symbol.toUpperCase();
  const { analysis, sessions, bars, latestDate, isStale, rows, longSessions } = await analyseStock(sym, period);
  const allBars = await getDailyBarsList(sym, 365).catch(() => []);
  const chartBars: Bar[] = toBars(allBars.map((b) => ({ tradeDate: b.tradeDate, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume })));

  const brokers = aggregateBrokerPeriod(sessions);
  const buyers = topBuyers(brokers, 10);
  const sellers = topSellers(brokers, 10);

  const sectorRow = await getStockSector(sym).catch(() => null);
  const sectorSymbols = sectorRow ? await getSectorSymbols(sectorRow.sector).catch(() => []) : [];
  let sectorChangePct: number | null = null;
  if (sectorSymbols.length) {
    const changes: number[] = [];
    for (const s of sectorSymbols.slice(0, 60)) {
      const b = await getDailyBarsList(s, 2).catch(() => []);
      if (b.length >= 2 && b[b.length - 1].close != null && b[b.length - 2].close) {
        changes.push(((b[b.length - 1].close! - b[b.length - 2].close!) / b[b.length - 2].close!) * 100);
      }
    }
    if (changes.length) sectorChangePct = Math.round((changes.reduce((a, x) => a + x, 0) / changes.length) * 100) / 100;
  }
  const indexRows = await getIndexDaily("NEPSE Index", 2).catch(() => []);
  const marketChangePct = indexRows.length >= 2 && indexRows[1]?.close
    ? Math.round(((indexRows[0].close - indexRows[1].close) / indexRows[1].close) * 10000) / 100
    : null;

  // Technicals from verified daily bars. Volume null → unavailable.
  const hasVolume = allBars.some((b) => b.volume != null && b.volume > 0);
  const rsiPts = chartBars.length >= 15 ? rsiSeries(chartBars, 14) : [];
  const rsi = rsiPts.length ? rsiPts[rsiPts.length - 1].value : null;
  const macdPts = chartBars.length >= 35 ? macdSeries(chartBars) : null;
  const macd = macdPts && macdPts.macd.length
    ? {
        macd: macdPts.macd[macdPts.macd.length - 1].value,
        signal: macdPts.signal[macdPts.signal.length - 1]?.value ?? null,
        histogram: macdPts.hist[macdPts.hist.length - 1]?.value ?? null,
      }
    : null;
  const sma20 = chartBars.length >= 20 ? sma(chartBars, 20) : [];
  const sma50 = chartBars.length >= 50 ? sma(chartBars, 50) : [];
  const ema20 = chartBars.length >= 20 ? ema(chartBars, 20) : [];
  const lastClose = chartBars.length ? chartBars[chartBars.length - 1].c : null;
  const maVals = {
    sma20: sma20.length ? sma20[sma20.length - 1].value : null,
    sma50: sma50.length ? sma50[sma50.length - 1].value : null,
    ema20: ema20.length ? ema20[ema20.length - 1].value : null,
  };
  // Support/resistance: lowest low / highest high of the last 60 sessions.
  const win60 = chartBars.slice(-60);
  const support = win60.length ? Math.min(...win60.map((b) => b.l)) : null;
  const resistance = win60.length ? Math.max(...win60.map((b) => b.h)) : null;

  const persisted = await getAccumulationDecisions(sym, 400).catch(() => []);
  const replay = analysis ? replayPhase(sessions, analysis.direction) : null;
  const decisionByDate = new Map((replay?.decisions ?? []).map((d) => [d.date, d.decision] as const));
  const history = sessions.map((s) => ({
    date: s.date,
    grossBuyQty: s.grossBuyQty,
    grossSellQty: s.grossSellQty,
    netQty: s.netQty,
    netAmt: s.netAmt,
    decision: decisionByDate.get(s.date) ?? "INSUFFICIENT EVIDENCE",
    score: analysis && s.date === sessions[sessions.length - 1].date ? analysis.score.total : null,
  }));
  const persistedByDate = new Map(persisted.map((p) => [p.tradeDate, p] as const));

  const backtest = await latestBacktestVerdict().catch(() => null);
  const dates = await getBrokerAggDates(120).catch(() => []);
  const dirForLab: "ACCUMULATION" | "DISTRIBUTION" = analysis?.direction ?? "ACCUMULATION";
  const brokerLab = brokerFirstAnalysis({
    symbol: sym,
    sessions60: longSessions,
    periodSessions: sessions.length,
    sessionKey: period,
    bars: allBars.map((b) => ({ tradeDate: b.tradeDate, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume })),
    direction: dirForLab,
    pv: analysis?.pv ?? { price: "unavailable", volume: "unavailable", priceChangePct: null, volumeRatio: null, note: "" },
    sector: analysis?.sector ?? { status: "unavailable", sector: sectorRow?.sector ?? null, sectorChangePct: null, relativeStrengthPct: null, note: "" },
    technical: { rsi, macdHistogram: macd?.histogram ?? null },
    isStale,
    hasBacktest: backtest?.verdict === "validated",
    backtestStatus: backtest?.verdict ?? "BACKTEST PENDING",
    marketChangePct,
  });

  return {
    symbol: sym,
    period,
    analysis,
    latestDate,
    isStale,
    hasData: sessions.length > 0,
    overview: analysis
      ? {
          classification: analysis.direction,
          score: analysis.score.total,
          scoreBand: analysis.scoreBand,
          confidence: analysis.confidence,
          status: analysis.status,
          phase: analysis.phase.phase,
          phaseStart: analysis.phaseInfo.phaseStart,
          phaseDurationSessions: analysis.phaseInfo.phaseDurationSessions,
          confirmations: analysis.phaseInfo.confirmations,
          weakeningSessions: analysis.phaseInfo.weakeningSessions,
      participation: analysis.participation,
      concentration: analysis.concentration,
          conflictingSessions: analysis.phaseInfo.conflictingSessions,
          netQty: analysis.netQty,
          netAmt: analysis.netAmt,
          priceConfirm: analysis.pv.price,
          volumeConfirm: analysis.pv.volume,
          sectorConfirm: analysis.sector.status,
          marketChangePct,
          backtestStatus: backtest?.verdict ?? "BACKTEST PENDING",
        }
      : null,
    brokerFlow: {
      buyers: buyers.map((b) => ({ brokerId: b.brokerId, buyQty: b.buyQty, sellQty: b.sellQty, netQty: b.netQty, buyAmt: b.buyAmt, sellAmt: b.sellAmt, netAmt: b.netAmt })),
      sellers: sellers.map((b) => ({ brokerId: b.brokerId, buyQty: b.buyQty, sellQty: b.sellQty, netQty: b.netQty, buyAmt: b.buyAmt, sellAmt: b.sellAmt, netAmt: b.netAmt })),
      daily: sessions.map((s) => ({ date: s.date, grossBuyQty: s.grossBuyQty, grossSellQty: s.grossSellQty, netQty: s.netQty, netBuyers: s.netBuyers, netSellers: s.netSellers, activeBrokers: s.activeBrokers })),
      totals: analysis
        ? { grossBuyQty: analysis.grossBuyQty, grossSellQty: analysis.grossSellQty, netQty: analysis.netQty, grossBuyAmt: analysis.grossBuyAmt, grossSellAmt: analysis.grossSellAmt, netAmt: analysis.netAmt }
        : null,
    },
    sector: {
      sector: sectorRow?.sector ?? null,
      subSector: sectorRow?.subSector ?? null,
      sectorChangePct,
      relativeStrengthPct: analysis?.sector.relativeStrengthPct ?? null,
      status: analysis?.sector.status ?? "unavailable",
      participation: sectorSymbols.length ? sectorSymbols.length : null,
      coverageNote: sectorRow ? `${sectorSymbols.length} symbols mapped to ${sectorRow.sector}` : "No sector mapping in store.",
    },
    technical: {
      rsi,
      macd,
      sma20: maVals.sma20,
      sma50: maVals.sma50,
      ema20: maVals.ema20,
      lastClose,
      support,
      resistance,
      volumeAvailable: hasVolume,
      status: !hasVolume ? "Volume unavailable — confidence reduced" : hasVolume && analysis ? `Price ${analysis.pv.price}, volume ${analysis.pv.volume}` : "unavailable",
    },
    history,
    persisted: persisted.map((p) => ({
      tradeDate: p.tradeDate,
      direction: p.direction,
      score: p.score,
      status: p.status,
      decision: p.decision,
      netQty: p.netQty,
      snapshotHash: p.snapshotHash,
    })),
    persistedByDate: [...persistedByDate.keys()],
    brokerLab,
    availableSessions: dates.slice().sort(),
    backtestStatus: backtest?.verdict ?? "BACKTEST PENDING",
  };
}

export async function getBrokerDetail(symbol: string, brokerId: string, period: DetailPeriodKey) {
  const sym = symbol.toUpperCase();
  const { sessions, latestDate, isStale } = await analyseStock(sym, period);
  const rowsByDate = sessions.map((s) => {
    const b = s.brokers.find((x) => x.brokerId === brokerId);
    return {
      date: s.date,
      buyQty: b?.buyQty ?? 0,
      sellQty: b?.sellQty ?? 0,
      netQty: b ? b.netQty : 0,
      buyAmt: b?.buyAmt ?? 0,
      sellAmt: b?.sellAmt ?? 0,
      netAmt: b ? b.netAmt : 0,
      active: Boolean(b),
    };
  });
  const totals = rowsByDate.reduce(
    (acc, r) => ({
      buyQty: acc.buyQty + r.buyQty,
      sellQty: acc.sellQty + r.sellQty,
      buyAmt: acc.buyAmt + r.buyAmt,
      sellAmt: acc.sellAmt + r.sellAmt,
    }),
    { buyQty: 0, sellQty: 0, buyAmt: 0, sellAmt: 0 },
  );
  const allBars = await getDailyBarsList(sym, 120).catch(() => []);
  return {
    symbol: sym,
    brokerId,
    period,
    latestDate,
    isStale,
    hasData: sessions.length > 0,
    totals: { ...totals, netQty: totals.buyQty - totals.sellQty, netAmt: totals.buyAmt - totals.sellAmt },
    daily: rowsByDate,
    bars: allBars.map((b) => ({ date: b.tradeDate, close: b.close })),
  };
}

export { aggregateBySession };
export type { BrokerRow };
