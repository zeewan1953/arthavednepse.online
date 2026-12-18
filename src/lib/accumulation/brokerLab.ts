/**
 * Broker-first Accumulation / Distribution analysis (pure maths).
 *
 * Target weights (initial, BACKTEST PENDING):
 *   Broker net position & quantity      25
 *   Broker participation & breadth      15
 *   Broker persistence & repeated acts  15
 *   Broker concentration & dominance    10
 *   Broker activity vs trading volume   10
 *   Price action & market structure     10
 *   Technical indicators                 5
 *   Data quality & evidence reliability 10
 * Broker-related factors = 75% of the score.
 *
 * All numbers come from verified broker rows / OHLC bars. Missing volume or
 * missing sessions stay null and are reported, never invented.
 */

import {
  aggregateBrokerPeriod,
  concentration,
  participationBalance,
  type BrokerAgg,
  type SessionFlow,
  type OhlcBar,
  type PriceVolumeConfirm,
  type SectorConfirm,
} from "./engine";

const r2 = (n: number) => Math.round(n * 100) / 100;

export type BrokerDetail = {
  brokerId: string;
  buyQty: number;
  sellQty: number;
  netQty: number;
  buyAmt: number;
  sellAmt: number;
  netAmt: number;
  activeSessions: number;
  netBuySessions: number;
  netSellSessions: number;
  neutralSessions: number;
  consecutiveNetBuy: number;
  consecutiveNetSell: number;
  avgNetPerActive: number;
  largestNetBuy: number;
  largestNetSell: number;
  firstActiveDate: string | null;
  lastActiveDate: string | null;
  pctOfMarketBuyQty: number | null;
  pctOfMarketSellQty: number | null;
  shareOfStockVolumePct: number | null;
  prevNetQty: number | null;
  changeNetQty: number | null;
  label:
    | "PERSISTENT_ACCUMULATOR"
    | "PERSISTENT_DISTRIBUTOR"
    | "REPEATED_BUYER"
    | "REPEATED_SELLER"
    | "ONE_DAY_BUYER"
    | "ONE_DAY_SELLER"
    | "NEW_BUYER"
    | "NEW_SELLER"
    | "REVERSAL_TO_BUY"
    | "REVERSAL_TO_SELL"
    | "WEAKENING_BUYER"
    | "WEAKENING_SELLER"
    | "MIXED";
};

export type EvidencePoint = {
  id: string;
  title: string;
  value: string;
  reference: string;
  direction: "Positive" | "Negative" | "Neutral";
  explanation: string;
  strength: number;
};

export type PeriodWindowSummary = {
  sessions: number;
  fromDate: string | null;
  toDate: string | null;
  activeBrokers: number;
  persistentAccumulators: number;
  persistentDistributors: number;
  newBuyers: number;
  reversalsToBuy: number;
  reversalsToSell: number;
  weakeningBuyers: number;
  topAccumulators: Array<{ brokerId: string; netQty: number; netBuySessions: number; streak: number }>;
  topDistributors: Array<{ brokerId: string; netQty: number; netSellSessions: number; streak: number }>;
};

export type BrokerFirstScore = {
  weights: Record<string, number>;
  parts: {
    netPosition: number;
    participation: number;
    persistence: number;
    concentration: number;
    volumeRelation: number;
    priceStructure: number;
    technical: number;
    dataQuality: number;
  };
  total: number;
  scoreBand: string;
  confidence: number;
  status: string;
  earlySignal: "EARLY_ACCUMULATION" | "EARLY_DISTRIBUTION" | "NONE";
  earlyReasons: string[];
};

export type BrokerLab = {
  symbol: string;
  period: { sessions: number; sessionsKey: string | null; fromDate: string | null; toDate: string | null };
  direction: "ACCUMULATION" | "DISTRIBUTION";
  totals: {
    grossBuyQty: number;
    grossSellQty: number;
    netQty: number;
    grossBuyAmt: number;
    grossSellAmt: number;
    netAmt: number;
    activeBrokers: number;
    netBuyers: number;
    netSellers: number;
  };
  brokers: BrokerDetail[];
  rankings: {
    topNetBuyers: BrokerDetail[];
    topNetSellers: BrokerDetail[];
    topGrossBuyers: BrokerDetail[];
    topGrossSellers: BrokerDetail[];
    persistentAccumulators: BrokerDetail[];
    persistentDistributors: BrokerDetail[];
    largestPositionChange: BrokerDetail[];
  };
  persistencePeriods: Record<string, PeriodWindowSummary>;
  daily: Array<{
    date: string;
    grossBuyQty: number;
    grossSellQty: number;
    netQty: number;
    netBuyers: number;
    netSellers: number;
    activeBrokers: number;
    stockVolume: number | null;
    brokerActivityPctOfVolume: number | null;
  }>;
  volumeRelation: {
    totalStockVolume: number | null;
    avgDailyVolume20: number | null;
    avgDailyVolume60: number | null;
    brokerGrossBuyQty: number;
    brokerGrossSellQty: number;
    top1BuySharePctOfVolume: number | null;
    top2BuySharePctOfVolume: number | null;
    top5BuySharePctOfVolume: number | null;
    top1SellSharePctOfVolume: number | null;
    top2SellSharePctOfVolume: number | null;
    top5SellSharePctOfVolume: number | null;
    top1NetBuySharePctOfVolume: number | null;
    top5NetBuySharePctOfVolume: number | null;
    avgBrokerActivityPerSession: number | null;
    lastSessionActivityVsAvgVolumePct: number | null;
    mismatchNote: string;
  };
  evidence: EvidencePoint[];
  insufficientEvidence: boolean;
  evidenceMessage: string | null;
  conflicting: Array<{ title: string; detail: string; direction: "Positive" | "Negative" | "Neutral" }>;
  score: BrokerFirstScore;
  quality: {
    sessionsAvailable: number;
    sessions60: number;
    volumeAvailable: boolean;
    stale: boolean;
    backtestStatus: string;
    notes: string[];
  };
};

function dirOf(netQty: number): "buy" | "sell" | "neutral" {
  if (netQty > 0) return "buy";
  if (netQty < 0) return "sell";
  return "neutral";
}

function streakAtEnd(sessions: SessionFlow[], brokerId: string, want: "buy" | "sell"): number {
  let streak = 0;
  for (let i = sessions.length - 1; i >= 0; i--) {
    const b = sessions[i].brokers.find((x) => x.brokerId === brokerId);
    if (!b) break;
    const d = dirOf(b.netQty);
    if (d === want) streak++;
    else break;
  }
  return streak;
}

export function buildBrokerDetails(
  sessions: SessionFlow[],
  prevSessions: SessionFlow[],
  stockVolumeByDate: Map<string, number | null>,
): BrokerDetail[] {
  const aggregated = aggregateBrokerPeriod(sessions);
  const totalBuy = aggregated.reduce((s, b) => s + b.buyQty, 0);
  const totalSell = aggregated.reduce((s, b) => s + b.sellQty, 0);
  const totalVolume = sessions.reduce((s, x) => {
    const v = stockVolumeByDate.get(x.date);
    return s + (v != null && v > 0 ? v : 0);
  }, 0);
  const hasVolume = sessions.some((x) => {
    const v = stockVolumeByDate.get(x.date);
    return v != null && v > 0;
  });
  const prevAgg = new Map(
    aggregateBrokerPeriod(prevSessions).map((b) => [b.brokerId, b] as const),
  );

  return aggregated.map((agg) => {
    let active = 0, nb = 0, ns = 0, neutral = 0;
    let first: string | null = null, last: string | null = null;
    let largestBuy = 0, largestSell = 0;
    const presentInPrev = new Set<string>();
    for (const s of sessions) {
      const b = s.brokers.find((x) => x.brokerId === agg.brokerId);
      if (!b) continue;
      active++;
      if (!first) first = s.date;
      last = s.date;
      const d = dirOf(b.netQty);
      if (d === "buy") nb++;
      else if (d === "sell") ns++;
      else neutral++;
      if (b.netQty > largestBuy) largestBuy = b.netQty;
      if (b.netQty < largestSell) largestSell = b.netQty;
    }
    for (const s of prevSessions) {
      if (s.brokers.some((x) => x.brokerId === agg.brokerId)) presentInPrev.add(s.date);
    }
    const prev = prevAgg.get(agg.brokerId);
    const prevNet = prev ? prev.netQty : null;
    const change = prevNet != null ? agg.netQty - prevNet : null;
    const conBuy = streakAtEnd(sessions, agg.brokerId, "buy");
    const conSell = streakAtEnd(sessions, agg.brokerId, "sell");

    let label: BrokerDetail["label"] = "MIXED";
    if (nb > 0 && ns === 0 && active === 1) label = "ONE_DAY_BUYER";
    else if (ns > 0 && nb === 0 && active === 1) label = "ONE_DAY_SELLER";
    else if (nb >= 2 && agg.netQty > 0 && nb > ns) {
      label = nb >= 3 || conBuy >= 2 ? "PERSISTENT_ACCUMULATOR" : "REPEATED_BUYER";
    } else if (ns >= 2 && agg.netQty < 0 && ns > nb) {
      label = ns >= 3 || conSell >= 2 ? "PERSISTENT_DISTRIBUTOR" : "REPEATED_SELLER";
    } else if (agg.netQty > 0) {
      if (prevNet == null && prevSessions.length > 0) label = "NEW_BUYER";
      else if (prevNet != null && prevNet < 0) label = "REVERSAL_TO_BUY";
      else if (prevNet != null && agg.netQty < prevNet) label = "WEAKENING_BUYER";
      else label = "REPEATED_BUYER";
    } else if (agg.netQty < 0) {
      if (prevNet == null && prevSessions.length > 0) label = "NEW_SELLER";
      else if (prevNet != null && prevNet > 0) label = "REVERSAL_TO_SELL";
      else if (prevNet != null && Math.abs(agg.netQty) < Math.abs(prevNet)) label = "WEAKENING_SELLER";
      else label = "REPEATED_SELLER";
    }
    // One-day big trade is never called persistent.
    if (active <= 1 && label === "PERSISTENT_ACCUMULATOR") label = "ONE_DAY_BUYER";
    if (active <= 1 && label === "PERSISTENT_DISTRIBUTOR") label = "ONE_DAY_SELLER";

    return {
      brokerId: agg.brokerId,
      buyQty: agg.buyQty,
      sellQty: agg.sellQty,
      netQty: agg.netQty,
      buyAmt: agg.buyAmt,
      sellAmt: agg.sellAmt,
      netAmt: agg.netAmt,
      activeSessions: active,
      netBuySessions: nb,
      netSellSessions: ns,
      neutralSessions: neutral,
      consecutiveNetBuy: conBuy,
      consecutiveNetSell: conSell,
      avgNetPerActive: active > 0 ? r2(agg.netQty / active) : 0,
      largestNetBuy: r2(largestBuy),
      largestNetSell: r2(largestSell),
      firstActiveDate: first,
      lastActiveDate: last,
      pctOfMarketBuyQty: totalBuy > 0 ? r2((agg.buyQty / totalBuy) * 100) : null,
      pctOfMarketSellQty: totalSell > 0 ? r2((agg.sellQty / totalSell) * 100) : null,
      shareOfStockVolumePct:
        hasVolume && totalVolume > 0 ? r2(((agg.buyQty + agg.sellQty) / (2 * totalVolume)) * 100) : null,
      prevNetQty: prevNet,
      changeNetQty: change,
      label,
    };
  });
}

export function brokerFirstAnalysis(input: {
  symbol: string;
  sessions60: SessionFlow[];
  periodSessions: number;
  sessionKey: string | null;
  bars: OhlcBar[];
  direction: "ACCUMULATION" | "DISTRIBUTION";
  pv: PriceVolumeConfirm;
  sector: SectorConfirm;
  technical: { rsi: number | null; macdHistogram: number | null };
  isStale: boolean;
  hasBacktest: boolean;
  backtestStatus: string;
  marketChangePct: number | null;
}): BrokerLab {
  const {
    symbol, sessions60, periodSessions, sessionKey, bars, direction,
    pv, sector, technical, isStale, marketChangePct,
  } = input;
  const sessions = sessions60.slice(-periodSessions);
  const prevSessions = sessions60.slice(
    Math.max(0, sessions60.length - periodSessions * 2),
    Math.max(0, sessions60.length - periodSessions),
  );
  const volByDate = new Map<string, number | null>();
  for (const b of bars) {
    if (b.volume != null && b.volume > 0) volByDate.set(b.tradeDate, b.volume);
  }
  const dateSet = new Set(sessions.map((s) => s.date));
  const periodBars = bars.filter((b) => dateSet.has(b.tradeDate));
  const stockVolumeByDate = new Map<string, number | null>();
  for (const d of dateSet) stockVolumeByDate.set(d, volByDate.get(d) ?? null);

  const brokers = buildBrokerDetails(sessions, prevSessions, stockVolumeByDate);
  const agg = aggregateBrokerPeriod(sessions);
  const totalBuy = sessions.reduce((s, x) => s + x.grossBuyQty, 0);
  const totalSell = sessions.reduce((s, x) => s + x.grossSellQty, 0);
  const grossBuyAmt = sessions.reduce((s, x) => s + x.grossBuyAmt, 0);
  const grossSellAmt = sessions.reduce((s, x) => s + x.grossSellAmt, 0);
  const netBuyers = agg.filter((b) => b.netQty > 0).length;
  const netSellers = agg.filter((b) => b.netQty < 0).length;

  const byNetDesc = [...brokers].sort((a, b) => b.netQty - a.netQty);
  const topNetBuyers = byNetDesc.filter((b) => b.netQty > 0).slice(0, 15);
  const topNetSellers = [...brokers].filter((b) => b.netQty < 0).sort((a, b) => a.netQty - b.netQty).slice(0, 15);
  const topGrossBuyers = [...brokers].sort((a, b) => b.buyQty - a.buyQty).slice(0, 15);
  const topGrossSellers = [...brokers].sort((a, b) => b.sellQty - a.sellQty).slice(0, 15);
  const persistentAccumulators = brokers
    .filter((b) => b.label === "PERSISTENT_ACCUMULATOR")
    .sort((a, b) => b.netBuySessions - a.netBuySessions || b.netQty - a.netQty);
  const persistentDistributors = brokers
    .filter((b) => b.label === "PERSISTENT_DISTRIBUTOR")
    .sort((a, b) => b.netSellSessions - a.netSellSessions || a.netQty - b.netQty);
  const largestPositionChange = brokers
    .filter((b) => b.changeNetQty != null && b.changeNetQty !== 0)
    .sort((a, b) => Math.abs(b.changeNetQty ?? 0) - Math.abs(a.changeNetQty ?? 0))
    .slice(0, 15);

  // Multi-period persistence summaries
  const persistencePeriods: Record<string, PeriodWindowSummary> = {};
  for (const n of [5, 15, 30, 60]) {
    const w = sessions60.slice(-n);
    const prev = sessions60.slice(Math.max(0, sessions60.length - n * 2), Math.max(0, sessions60.length - n));
    const details = buildBrokerDetails(w, prev, stockVolumeByDate);
    persistencePeriods[String(n)] = {
      sessions: w.length,
      fromDate: w[0]?.date ?? null,
      toDate: w[w.length - 1]?.date ?? null,
      activeBrokers: details.length,
      persistentAccumulators: details.filter((b) => b.label === "PERSISTENT_ACCUMULATOR").length,
      persistentDistributors: details.filter((b) => b.label === "PERSISTENT_DISTRIBUTOR").length,
      newBuyers: details.filter((b) => b.label === "NEW_BUYER").length,
      reversalsToBuy: details.filter((b) => b.label === "REVERSAL_TO_BUY").length,
      reversalsToSell: details.filter((b) => b.label === "REVERSAL_TO_SELL").length,
      weakeningBuyers: details.filter((b) => b.label === "WEAKENING_BUYER").length,
      topAccumulators: details
        .filter((b) => b.netQty > 0 && b.netBuySessions >= 2)
        .sort((a, b) => b.netQty - a.netQty)
        .slice(0, 5)
        .map((b) => ({ brokerId: b.brokerId, netQty: b.netQty, netBuySessions: b.netBuySessions, streak: b.consecutiveNetBuy })),
      topDistributors: details
        .filter((b) => b.netQty < 0 && b.netSellSessions >= 2)
        .sort((a, b) => a.netQty - b.netQty)
        .slice(0, 5)
        .map((b) => ({ brokerId: b.brokerId, netQty: b.netQty, netSellSessions: b.netSellSessions, streak: b.consecutiveNetSell })),
    };
  }

  // Daily participation + volume reconciliation
  const daily = sessions.map((s) => {
    const v = stockVolumeByDate.get(s.date) ?? null;
    const gross = s.grossBuyQty + s.grossSellQty;
    return {
      date: s.date,
      grossBuyQty: s.grossBuyQty,
      grossSellQty: s.grossSellQty,
      netQty: s.netQty,
      netBuyers: s.netBuyers,
      netSellers: s.netSellers,
      activeBrokers: s.activeBrokers,
      stockVolume: v,
      brokerActivityPctOfVolume: v != null && v > 0 ? r2((gross / (2 * v)) * 100) : null,
    };
  });

  const volDates = daily.map((d) => d.stockVolume).filter((v): v is number => v != null && v > 0);
  const totalStockVolume = volDates.length ? volDates.reduce((a, x) => a + x, 0) : null;
  const barsWithVol = bars.filter((b) => b.volume != null && b.volume > 0).map((b) => b.volume as number);
  const avgDailyVolume20 = barsWithVol.length
    ? r2(barsWithVol.slice(-20).reduce((a, x) => a + x, 0) / Math.min(20, barsWithVol.length)) : null;
  const avgDailyVolume60 = barsWithVol.length
    ? r2(barsWithVol.slice(-60).reduce((a, x) => a + x, 0) / Math.min(60, barsWithVol.length)) : null;
  const sortedBuy = [...brokers].map((b) => b.buyQty).sort((a, b) => b - a);
  const sortedSell = [...brokers].map((b) => b.sellQty).sort((a, b) => b - a);
  const sum = (arr: number[], k: number) => arr.slice(0, k).reduce((a, x) => a + x, 0);
  const pctVol = (q: number) => (totalStockVolume && totalStockVolume > 0 ? r2((q / totalStockVolume) * 100) : null);
  const topNetBuys = topNetBuyers.map((b) => b.netQty);
  const lastDay = daily[daily.length - 1];
  const mismatchNote = totalStockVolume == null
    ? "Stock volume data उपलब्ध छैन — broker quantity र stock volume को अनुपात null राखिएको छ (अनुमान गरिएको छैन)।"
    : "Broker gross buy र gross sell floorsheet quantity हुन्; दुवैमा एउटै transaction को buyer र seller समावेश हुन्छ। तुलनाको denominator = अवधिको कुल stock volume (daily volume को जोड)। Gross turnover लाई directional demand नभनिन्छ; direction net quantity बाट लिइन्छ।";

  const volumeRelation: BrokerLab["volumeRelation"] = {
    totalStockVolume,
    avgDailyVolume20,
    avgDailyVolume60,
    brokerGrossBuyQty: totalBuy,
    brokerGrossSellQty: totalSell,
    top1BuySharePctOfVolume: sortedBuy.length ? pctVol(sortedBuy[0]) : null,
    top2BuySharePctOfVolume: sortedBuy.length ? pctVol(sum(sortedBuy, 2)) : null,
    top5BuySharePctOfVolume: sortedBuy.length ? pctVol(sum(sortedBuy, 5)) : null,
    top1SellSharePctOfVolume: sortedSell.length ? pctVol(sortedSell[0]) : null,
    top2SellSharePctOfVolume: sortedSell.length ? pctVol(sum(sortedSell, 2)) : null,
    top5SellSharePctOfVolume: sortedSell.length ? pctVol(sum(sortedSell, 5)) : null,
    top1NetBuySharePctOfVolume: topNetBuys.length ? pctVol(topNetBuys[0]) : null,
    top5NetBuySharePctOfVolume: topNetBuys.length ? pctVol(sum(topNetBuys, 5)) : null,
    avgBrokerActivityPerSession: sessions.length
      ? r2((daily.reduce((a, d) => a + (d.brokerActivityPctOfVolume ?? 0), 0)) / Math.max(1, daily.filter((d) => d.brokerActivityPctOfVolume != null).length))
      : null,
    lastSessionActivityVsAvgVolumePct: lastDay && lastDay.stockVolume && avgDailyVolume20
      ? r2((lastDay.stockVolume / avgDailyVolume20) * 100) : null,
    mismatchNote,
  };

  const conc = concentration(agg);
  const pb = participationBalance(sessions);
  const dirSign = direction === "ACCUMULATION" ? 1 : -1;
  const alignedBrokers = direction === "ACCUMULATION" ? netBuyers : netSellers;
  const alignedDetails = brokers.filter((b) =>
    direction === "ACCUMULATION" ? b.netQty > 0 : b.netQty < 0,
  );
  const persistentCount = alignedDetails.filter((b) =>
    direction === "ACCUMULATION"
      ? b.label === "PERSISTENT_ACCUMULATOR" || b.netBuySessions >= 2
      : b.label === "PERSISTENT_DISTRIBUTOR" || b.netSellSessions >= 2,
  ).length;
  const alignedNetSum = alignedDetails.reduce((s, b) => s + Math.abs(b.netQty), 0);
  const grossDir = direction === "ACCUMULATION" ? totalBuy : totalSell;
  const netRatio = grossDir > 0 ? Math.min(1, alignedNetSum / grossDir) : 0;
  const top5AlignedNet = [...alignedDetails].sort((a, b) => Math.abs(b.netQty) - Math.abs(a.netQty)).slice(0, 5).reduce((s, b) => s + Math.abs(b.netQty), 0);

  // Previous-period comparison (same length, only if enough sessions exist)
  const hasPrev = prevSessions.length >= Math.max(1, Math.floor(periodSessions / 2));
  const prevPb = hasPrev ? participationBalance(prevSessions) : null;
  const prevAlignedCount = prevSessions.length
    ? aggregateBrokerPeriod(prevSessions).filter((b) => (direction === "ACCUMULATION" ? b.netQty > 0 : b.netQty < 0)).length
    : null;
  const breadthTrend = prevAlignedCount != null ? alignedBrokers - prevAlignedCount : null;

  const prevVolumes = prevSessions.map((s) => volByDate.get(s.date)).filter((v): v is number => v != null && v > 0);
  const curVolumes = daily.map((d) => d.stockVolume).filter((v): v is number => v != null && v > 0);
  const avgVolPrev = prevVolumes.length ? prevVolumes.reduce((a, x) => a + x, 0) / prevVolumes.length : null;
  const avgVolCur = curVolumes.length ? curVolumes.reduce((a, x) => a + x, 0) / curVolumes.length : null;
  const volumeTrendPct = avgVolPrev && avgVolCur != null ? r2(((avgVolCur - avgVolPrev) / avgVolPrev) * 100) : null;

  // ── Evidence points (independent, only when supported by data) ──
  const evidence: EvidencePoint[] = [];
  const dirWord = direction === "ACCUMULATION" ? "net buying" : "net selling";
  if (alignedNetSum > 0) {
    evidence.push({
      id: "net_strength",
      title: direction === "ACCUMULATION" ? "ब्रोकर नेट बाइङ बल" : "ब्रोकर नेट सेलिङ बल",
      value: `${alignedDetails.length} brokers, कुल ${fmtQty(alignedNetSum)} kitta ${dirWord} (gross ${direction === "ACCUMULATION" ? "buy" : "sell"} को ${(netRatio * 100).toFixed(1)}%)`,
      reference: `${sessions[0]?.date ?? "—"} → ${sessions[sessions.length - 1]?.date ?? "—"} (${sessions.length} session)`,
      direction: netRatio >= 0.1 ? "Positive" : netRatio >= 0.03 ? "Neutral" : "Negative",
      explanation: direction === "ACCUMULATION"
        ? "नेट खरिद गर्ने ब्रोकरको कुल quantity gross buy को तुलनामा छ — यो संकेतलाई बल दिन्छ।"
        : "नेट बेच्ने ब्रोकरको कुल quantity gross sell को तुलनामा छ — यो संकेतलाई बल दिन्छ।",
      strength: 100 * netRatio,
    });
  }
  if (brokers.length > 0) {
    const pct = r2((alignedBrokers / brokers.length) * 100);
    evidence.push({
      id: "breadth",
      title: direction === "ACCUMULATION" ? "नेट खरिद ब्रोकर संख्या र हिस्सा" : "नेट बिक्री ब्रोकर संख्या र हिस्सा",
      value: `${alignedBrokers} / ${brokers.length} brokers (${pct}%)`,
      reference: hasPrev ? `अघिल्लो अवधि: ${prevAlignedCount ?? "—"} brokers` : "अघिल्लो अवधि डाटा छैन",
      direction: pct >= 55 ? "Positive" : pct >= 45 ? "Neutral" : "Negative",
      explanation: pct >= 45
        ? "सक्रिय ब्रोकरमध्ये लगभग आधा वा बढी एउटै दिशामा छन् — breadth ले संकेतलाई समर्थन गर्छ।"
        : "धेरै ब्रोकर विपरीत दिशामा छन् — breadth ले संकेतसँग बाझ्छ।",
      strength: 40 + Math.abs(pct - 50),
    });
  }
  if (persistentCount > 0) {
    evidence.push({
      id: "persistence",
      title: direction === "ACCUMULATION" ? "दोहोरिएको खरिद (persistence)" : "दोहोरिएको बिक्री (persistence)",
      value: `${persistentCount} brokers ले ${periodSessions} session मा २+ पटक ${dirWord} गरेका छन्`,
      reference: `अवधि ${sessions.length} session`,
      direction: persistentCount >= 3 ? "Positive" : "Neutral",
      explanation: "एउटै ब्रोकरले धेरै session मा दोहोर्याएर उही दिशामा कारोबार गर्नु one-day spike भन्दा बलियो प्रमाण हो।",
      strength: 60 + Math.min(30, persistentCount * 5),
    });
  }
  {
    const share = direction === "ACCUMULATION" ? conc.topNetBuySharePct : conc.topNetSellSharePct;
    if (share != null) {
      const top = direction === "ACCUMULATION" ? topNetBuyers[0] : topNetSellers[0];
      evidence.push({
        id: "concentration",
        title: "शीर्ष ब्रोकर केन्द्रीकरण",
        value: `Top broker ${top?.brokerId ?? "—"} = ${share}% ${direction === "ACCUMULATION" ? "positive net" : "negative net"}; Top-2 gross ${direction === "ACCUMULATION" ? conc.top2BuySharePct : conc.top2SellSharePct}%`,
        reference: `${sessions.length} session aggregate`,
        direction: share >= 40 ? "Positive" : share >= 20 ? "Neutral" : "Negative",
        explanation: "केन्द्रीकरणले प्रभाव बुझाउँछ, तर धेरै उच्च भए exit/liquidity जोखिम पनि बढाउँछ।",
        strength: 50 + Math.min(30, share / 2),
      });
    }
  }
  if (totalStockVolume != null && totalStockVolume > 0) {
    const pct = r2((top5AlignedNet / totalStockVolume) * 100);
    evidence.push({
      id: "net_vs_volume",
      title: direction === "ACCUMULATION" ? "ब्रोकर खरिद quantity vs stock volume" : "ब्रोकर बिक्री quantity vs stock volume",
      value: `Top-5 ${direction === "ACCUMULATION" ? "net buyers" : "net sellers"} = ${fmtQty(top5AlignedNet)} kitta = कुल volume को ${pct}%`,
      reference: `कुल stock volume ${fmtQty(totalStockVolume)} kitta (${volDates.length}/${sessions.length} session मा volume available)`,
      direction: pct >= 5 ? "Positive" : pct >= 1 ? "Neutral" : "Negative",
      explanation: "ब्रोकरको directional quantity stock volume सँग तुलना गरिएको छ — denominator स्पष्ट छ।",
      strength: 50 + Math.min(30, pct * 2),
    });
  }
  if (breadthTrend != null) {
    evidence.push({
      id: "breadth_trend",
      title: "ब्रोकर सहभागिता परिवर्तन",
      value: `${alignedBrokers} vs ${prevAlignedCount} brokers (${breadthTrend >= 0 ? "+" : ""}${breadthTrend})`,
      reference: "अघिल्लो समान अवधि",
      direction: breadthTrend > 0 ? "Positive" : breadthTrend < 0 ? "Negative" : "Neutral",
      explanation: breadthTrend > 0
        ? "दिशात्मक ब्रोकर संख्या बढेको छ — सहभागिता सुधार हुँदैछ।"
        : breadthTrend < 0
          ? "दिशात्मक ब्रोकर संख्या घटेको छ — सहभागिता कमजोर हुँदैछ।"
          : "सहभागिता अघिल्लो अवधि सरह छ।",
      strength: 45 + Math.min(25, Math.abs(breadthTrend) * 3),
    });
  }
  if (pv.priceChangePct != null) {
    evidence.push({
      id: "price_structure",
      title: "मूल्य संरचना",
      value: `अवधिमा मूल्य ${pv.priceChangePct >= 0 ? "+" : ""}${pv.priceChangePct}% (${pv.price})`,
      reference: `${sessions[0]?.date ?? "—"} → ${sessions[sessions.length - 1]?.date ?? "—"}`,
      direction: pv.price === "supports" ? "Positive" : pv.price === "conflicts" ? "Negative" : "Neutral",
      explanation: pv.price === "conflicts"
        ? "मूल्यले ब्रोकर दिशासँग मेल खाँदैन — early signal हुन सक्छ तर जोखिम छ।"
        : "मूल्यले ब्रोकर दिशालाई समर्थन गर्छ।",
      strength: 40 + Math.abs(pv.priceChangePct),
    });
  }
  if (volumeTrendPct != null) {
    evidence.push({
      id: "volume_trend",
      title: "Volume परिवर्तन",
      value: `औसत volume ${volumeTrendPct >= 0 ? "+" : ""}${volumeTrendPct}% अघिल्लो अवधिको तुलनामा`,
      reference: "अघिल्लो समान अवधि",
      direction: volumeTrendPct >= 10 ? "Positive" : volumeTrendPct <= -10 ? "Negative" : "Neutral",
      explanation: volumeTrendPct >= 10
        ? "Volume बढेको छ र broker शुरूवातसँग मेल खान्छ।"
        : "Volume मा उल्लेख्य वृद्धि छैन।",
      strength: 35 + Math.min(25, Math.abs(volumeTrendPct) / 2),
    });
  }
  // Multiple independent brokers with meaningful net quantity (>=0.5% of gross directional)
  const meaningful = alignedDetails.filter((b) => Math.abs(b.netQty) >= Math.max(1, grossDir * 0.005));
  if (meaningful.length >= 2) {
    evidence.push({
      id: "multiple_brokers",
      title: "धेरै स्वतन्त्र ब्रोकर",
      value: `${meaningful.length} brokers प्रत्येकको net quantity gross ${direction === "ACCUMULATION" ? "buy" : "sell"} को ०.५%+ बराबर`,
      reference: `${sessions.length} session`,
      direction: meaningful.length >= 4 ? "Positive" : "Neutral",
      explanation: "एउटै ब्रोकरमा मात्र सीमित नभई धेरै ब्रोकर स्वतन्त्र रूपमा एउटै दिशामा छन्।",
      strength: 40 + Math.min(25, meaningful.length * 4),
    });
  }
  // Price stability despite selling pressure (accumulation) / high volume weak progress (distribution)
  if (direction === "ACCUMULATION" && pv.priceChangePct != null && pv.priceChangePct >= -3 && pv.price !== "conflicts") {
    evidence.push({
      id: "price_stable",
      title: "बिक्री दबाबमा मूल्य स्थिर",
      value: `नेट बिक्रेता ${netSellers} brokers हुँदा मूल्य ${pv.priceChangePct}%`,
      reference: `${sessions[0]?.date ?? "—"} → ${sessions[sessions.length - 1]?.date ?? "—"}`,
      direction: "Positive",
      explanation: "बिक्रेता सक्रिय हुँदा पनि मूल्य धेरै नघट्नु absorption को संकेत हुन सक्छ।",
      strength: 35,
    });
  }
  if (direction === "DISTRIBUTION" && pv.priceChangePct != null && pv.volumeRatio != null && pv.volumeRatio >= 1.1 && pv.priceChangePct <= 1) {
    evidence.push({
      id: "high_volume_weak_price",
      title: "उच्च volume, कमजोर मूल्य प्रगति",
      value: `Volume ratio ${pv.volumeRatio}x, मूल्य ${pv.priceChangePct}%`,
      reference: "अघिल्लो session हरूको औसत",
      direction: "Positive",
      explanation: "Volume बढ्दा पनि मूल्य बढ्न नसक्नु distribution को प्रमाण हुन सक्छ।",
      strength: 35,
    });
  }
  evidence.sort((a, b) => b.strength - a.strength);
  const topEvidence = evidence.slice(0, 9);
  const insufficientEvidence = evidence.length < 5;

  // ── Conflicting evidence / risks ──
  const conflicting: BrokerLab["conflicting"] = [];
  if (pv.price === "conflicts") {
    conflicting.push({
      title: "मूल्यले ब्रोकर दिशासँग बाझ्छ",
      detail: `ब्रोकर flow ${direction} देखाउँछ तर मूल्य ${pv.priceChangePct ?? "—"}% (${pv.price}).`,
      direction: "Negative",
    });
  }
  if (breadthTrend != null && breadthTrend < 0) {
    conflicting.push({
      title: "दिशात्मक ब्रोकर संख्या घट्दै",
      detail: `${prevAlignedCount} बाट ${alignedBrokers} ब्रोकरमा झरेको — breadth कमजोर हुँदैछ।`,
      direction: "Negative",
    });
  }
  if (persistentCount === 0) {
    conflicting.push({
      title: "दोहोरिएको activity छैन",
      detail: "कुनै पनि ब्रोकरले २+ session मा उही दिशामा नेट कारोबार देखाएको छैन — one-day flow हुन सक्छ।",
      direction: "Negative",
    });
  }
  if (totalStockVolume == null) {
    conflicting.push({
      title: "Volume डाटा उपलब्ध छैन",
      detail: "Broker quantity vs stock volume अनुपात गणना गर्न सकिएको छैन; confidence घटाइएको छ।",
      direction: "Neutral",
    });
  }
  const shareConc = direction === "ACCUMULATION" ? conc.top2BuySharePct : conc.top2SellSharePct;
  if (shareConc != null && shareConc > 70) {
    conflicting.push({
      title: "उच्च केन्द्रीकरण जोखिम",
      detail: `Top-2 gross share ${shareConc}% — एउटा ब्रोकर बाहिरिए भारी pressure पर्न सक्छ।`,
      direction: "Neutral",
    });
  }
  if (isStale) {
    conflicting.push({ title: "पुरानो डाटा", detail: "Son verified session stale छ — confidence घटाइएको छ।", direction: "Neutral" });
  }

  // ── Broker-first scoring (weights per spec) ──
  const maxStreak = alignedDetails.reduce(
    (m, b) => Math.max(m, direction === "ACCUMULATION" ? b.consecutiveNetBuy : b.consecutiveNetSell),
    0,
  );
  const netshareParts = {
    netPosition: r2(25 * Math.min(1, netRatio * 2.5)),
    participation: r2(15 * clamp01(alignedBrokers / Math.max(1, brokers.length) * 1.15)),
    persistence: r2(15 * clamp01(0.6 * (persistentCount / Math.max(1, alignedDetails.length || 1)) + 0.4 * Math.min(1, maxStreak / 3))),
    concentration: r2(10 * clamp01((concShareDir(direction, conc) ?? 0) / 55)),
    volumeRelation: totalStockVolume != null ? r2(10 * clamp01(0.5 * Math.min(1, (totalBuy + totalSell) / Math.max(1, 2 * totalStockVolume) * 1.2) + 0.5 * Math.min(1, netRatio * 2.5))) : 0,
    priceStructure: r2(10 * (pv.price === "supports" ? 1 : pv.price === "neutral" ? 0.45 : 0) + (pv.volume === "supports" ? 0 : 0)),
    technical: r2(technicalScore(technical, direction) * 5),
    dataQuality: 0,
  };
  // priceStructure includes market alignment (0-10 split price 7 + market 3)
  {
    const pricePart = pv.price === "supports" ? 7 : pv.price === "neutral" ? 3 : 0;
    const mktPart = marketChangePct == null ? 1.5 : (direction === "ACCUMULATION" ? marketChangePct >= -0.3 : marketChangePct <= 0.3) ? 3 : 1;
    netshareParts.priceStructure = r2(pricePart + mktPart);
  }
  {
    let q = 10;
    if (sessions.length < 3) q -= 3;
    if (sessions.length < 2) q -= 3;
    if (isStale) q -= 2;
    if (totalStockVolume == null) q -= 2;
    if (brokers.length < 3) q -= 1;
    netshareParts.dataQuality = r2(Math.max(0, Math.min(10, q)));
  }
  const parts = netshareParts;
  const total = Math.round(Math.max(0, Math.min(100,
    parts.netPosition + parts.participation + parts.persistence + parts.concentration +
    parts.volumeRelation + parts.priceStructure + parts.technical + parts.dataQuality)));
  const scoreBand = total >= 85 ? "Very Strong" : total >= 70 ? "Strong" : total >= 55 ? "Developing" : total >= 40 ? "Neutral / Mixed" : "Weak";

  let confidence = 100;
  if (sessions.length < 3) confidence -= 20;
  if (totalStockVolume == null) confidence -= 15;
  if (pv.price === "unavailable") confidence -= 15;
  if (sector.status === "unavailable") confidence -= 10;
  if (isStale) confidence -= 10;
  if (brokers.length < 3) confidence -= 15;
  if (insufficientEvidence) confidence -= 20;
  confidence = Math.max(0, Math.min(100, Math.round(confidence)));

  let status: string;
  if (sessions.length === 0) status = "PENDING DATA";
  else if (sessions.length < 2 || insufficientEvidence) status = insufficientEvidence && sessions.length >= 2 ? "INSUFFICIENT EVIDENCE" : "DEVELOPING";
  else if (dirSign * (netRatio - 0.03) > 0 && persistentCount === 0) status = "DEVELOPING";
  else if (pv.price === "conflicts" && persistentCount < 2) status = "CONFLICTING";
  else if (total >= 55 && confidence >= 50 && persistentCount >= 1 && alignedBrokers >= 2) {
    status = input.hasBacktest && confidence >= 60 ? "CONFIRMED" : "DEVELOPING";
  } else status = total >= 40 ? "DEVELOPING" : "INSUFFICIENT EVIDENCE";

  const earlyBuy = direction === "ACCUMULATION" && persistentCount >= 2 && alignedBrokers >= 3 && netRatio >= 0.05 && pv.price !== "conflicts" && (breadthTrend == null || breadthTrend >= 0);
  const earlySell = direction === "DISTRIBUTION" && persistentCount >= 2 && alignedBrokers >= 3 && netRatio >= 0.05 && pv.price !== "conflicts" && (breadthTrend == null || breadthTrend >= 0);
  const earlySignal = earlyBuy ? "EARLY_ACCUMULATION" : earlySell ? "EARLY_DISTRIBUTION" : "NONE";
  const earlyReasons: string[] = [];
  if (persistentCount >= 2) earlyReasons.push(`${persistentCount} ब्रोकर दोहोरिएर ${dirWord} गर्दैछन्`);
  if (alignedBrokers >= 3) earlyReasons.push(`${alignedBrokers} ब्रोकर एउटै दिशामा (breadth)`);
  if (netRatio >= 0.05) earlyReasons.push(`net quantity gross को ${(netRatio * 100).toFixed(1)}% (stock volume सँग तुलनीय)`);
  if (breadthTrend != null && breadthTrend >= 0) earlyReasons.push(`broker participation ${breadthTrend >= 0 ? "सुधार" : "कमजोर"} (${breadthTrend >= 0 ? "+" : ""}${breadthTrend})`);
  if (pv.price !== "conflicts" && pv.priceChangePct != null) earlyReasons.push(`price breakout अझै confirm भएको छैन (${pv.priceChangePct}%)`);

  const qualityNotes: string[] = [];
  if (totalStockVolume == null) qualityNotes.push("Volume unavailable — volume-relation score 0 and confidence reduced.");
  if (sessions.length < periodSessions) qualityNotes.push(`Requested ${periodSessions} sessions, only ${sessions.length} verified session(s) available.`);
  if (isStale) qualityNotes.push("Latest snapshot is stale — last verified result kept.");
  if (!input.hasBacktest) qualityNotes.push("Weights are BACKTEST PENDING (not validated yet).");
  if (brokers.length < 3) qualityNotes.push("Very few broker rows — evidence may be insufficient.");

  const activeBrokerCount = brokers.length;
  return {
    symbol,
    period: {
      sessions: sessions.length,
      sessionsKey: sessionKey,
      fromDate: sessions[0]?.date ?? null,
      toDate: sessions[sessions.length - 1]?.date ?? null,
    },
    direction,
    totals: {
      grossBuyQty: totalBuy, grossSellQty: totalSell, netQty: totalBuy - totalSell,
      grossBuyAmt, grossSellAmt, netAmt: grossBuyAmt - grossSellAmt,
      activeBrokers: activeBrokerCount, netBuyers, netSellers,
    },
    brokers,
    rankings: {
      topNetBuyers, topNetSellers, topGrossBuyers, topGrossSellers,
      persistentAccumulators, persistentDistributors, largestPositionChange,
    },
    persistencePeriods,
    daily,
    volumeRelation,
    evidence: topEvidence,
    insufficientEvidence,
    evidenceMessage: insufficientEvidence ? "Insufficient Evidence — More Broker Data Required." : null,
    conflicting,
    score: {
      weights: {
        netPosition: 25, participation: 15, persistence: 15, concentration: 10,
        volumeRelation: 10, priceStructure: 10, technical: 5, dataQuality: 10,
      },
      parts,
      total,
      scoreBand,
      confidence,
      status,
      earlySignal,
      earlyReasons,
    },
    quality: {
      sessionsAvailable: sessions.length,
      sessions60: sessions60.length,
      volumeAvailable: totalStockVolume != null,
      stale: isStale,
      backtestStatus: input.backtestStatus,
      notes: qualityNotes,
    },
  };
}

function concShareDir(direction: "ACCUMULATION" | "DISTRIBUTION", conc: { top2BuySharePct: number | null; top2SellSharePct: number | null }): number | null {
  return direction === "ACCUMULATION" ? conc.top2BuySharePct : conc.top2SellSharePct;
}

function technicalScore(t: { rsi: number | null; macdHistogram: number | null }, direction: "ACCUMULATION" | "DISTRIBUTION"): number {
  if (t.rsi == null && t.macdHistogram == null) return 0;
  let s = 0.5;
  if (t.macdHistogram != null) s += (direction === "ACCUMULATION" ? t.macdHistogram > 0 : t.macdHistogram < 0) ? 0.35 : -0.25;
  if (t.rsi != null) s += (direction === "ACCUMULATION" ? t.rsi >= 40 && t.rsi <= 70 : t.rsi <= 60 && t.rsi >= 30) ? 0.15 : -0.1;
  return Math.max(0, Math.min(1, s));
}

function clamp01(n: number) {
  return Math.max(0, Math.min(1, n));
}

function fmtQty(n: number): string {
  if (!Number.isFinite(n)) return "—";
  return Math.round(n).toLocaleString("en-IN");
}

export type { BrokerAgg };
