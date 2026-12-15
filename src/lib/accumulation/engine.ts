/**
 * Accumulation & Distribution intelligence engine.
 *
 * Pure calculations over verified store rows. No DB access, no network.
 * The service layer (service.ts) loads rows through Atharv and calls
 * these functions. Keeping the maths pure makes every rule unit-testable.
 *
 * Concepts are kept separate on purpose:
 *   - score (0-100): weighted evidence strength. NOT a probability.
 *   - confidence (0-100): how complete and consistent the evidence is.
 *   - status: DEVELOPING / CONFIRMED / WEAKENING / CONFLICTING /
 *     INVALIDATED / INSUFFICIENT EVIDENCE / BACKTEST PENDING / PENDING DATA.
 * A high score never creates CONFIRMED by itself. CONFIRMED also needs
 * repeated valid-session evidence and completed backtest validation.
 *
 * Weights are preliminary hypotheses and stay labelled BACKTEST PENDING
 * until historical validation passes (see backtest.ts).
 */

export type AdPeriodKey = "today" | "3d" | "7d" | "15d" | "1m";
export const AD_PERIODS: Array<{ key: AdPeriodKey; label: string; sessions: number }> = [
  { key: "today", label: "Today", sessions: 1 },
  { key: "3d", label: "3 Days", sessions: 3 },
  { key: "7d", label: "7 Days", sessions: 7 },
  { key: "15d", label: "15 Days", sessions: 15 },
  { key: "1m", label: "1 Month", sessions: 22 },
];
export const ANALYSIS_VERSION = "accdist-v1";

export function periodSessions(key: AdPeriodKey): number {
  return AD_PERIODS.find((p) => p.key === key)?.sessions ?? 1;
}

/** Last N valid sessions out of an ascending date list. */
export function lastSessions(ascendingDates: string[], n: number): string[] {
  if (n <= 0) return [];
  return ascendingDates.slice(-n);
}

export type BrokerRow = {
  tradeDate: string;
  stockSymbol: string;
  brokerId: string;
  buyQty: number;
  sellQty: number;
  buyAmt: number;
  sellAmt: number;
};

const r0 = (n: number) => Math.round(n * 100) / 100;
const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

export type BrokerAgg = {
  brokerId: string;
  buyQty: number;
  sellQty: number;
  netQty: number;
  buyAmt: number;
  sellAmt: number;
  netAmt: number;
};

export type SessionFlow = {
  date: string;
  grossBuyQty: number;
  grossSellQty: number;
  grossBuyAmt: number;
  grossSellAmt: number;
  netQty: number;
  netAmt: number;
  netBuyers: number;
  netSellers: number;
  /** Brokers with any activity that day. */
  activeBrokers: number;
  brokers: BrokerAgg[];
};

export function aggregateBySession(rows: BrokerRow[], symbol: string): SessionFlow[] {
  const byDate = new Map<string, Map<string, BrokerAgg>>();
  for (const r of rows) {
    if (r.stockSymbol !== symbol) continue;
    let day = byDate.get(r.tradeDate);
    if (!day) { day = new Map(); byDate.set(r.tradeDate, day); }
    const cur = day.get(r.brokerId) ?? {
      brokerId: r.brokerId, buyQty: 0, sellQty: 0, netQty: 0, buyAmt: 0, sellAmt: 0, netAmt: 0,
    };
    cur.buyQty += r.buyQty; cur.sellQty += r.sellQty;
    cur.buyAmt += r.buyAmt; cur.sellAmt += r.sellAmt;
    cur.netQty = cur.buyQty - cur.sellQty;
    cur.netAmt = cur.buyAmt - cur.sellAmt;
    day.set(r.brokerId, cur);
  }
  return [...byDate.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([date, day]) => {
      const brokers = [...day.values()];
      const grossBuyQty = brokers.reduce((s, b) => s + b.buyQty, 0);
      const grossSellQty = brokers.reduce((s, b) => s + b.sellQty, 0);
      const grossBuyAmt = brokers.reduce((s, b) => s + b.buyAmt, 0);
      const grossSellAmt = brokers.reduce((s, b) => s + b.sellAmt, 0);
      return {
        date,
        grossBuyQty, grossSellQty, grossBuyAmt, grossSellAmt,
        netQty: grossBuyQty - grossSellQty,
        netAmt: grossBuyAmt - grossSellAmt,
        netBuyers: brokers.filter((b) => b.netQty > 0).length,
        netSellers: brokers.filter((b) => b.netQty < 0).length,
        activeBrokers: brokers.length,
        brokers,
      };
    });
}

export function aggregateBrokerPeriod(sessions: SessionFlow[]): BrokerAgg[] {
  const byBroker = new Map<string, BrokerAgg>();
  for (const s of sessions) {
    for (const b of s.brokers) {
      const cur = byBroker.get(b.brokerId) ?? {
        brokerId: b.brokerId, buyQty: 0, sellQty: 0, netQty: 0, buyAmt: 0, sellAmt: 0, netAmt: 0,
      };
      cur.buyQty += b.buyQty; cur.sellQty += b.sellQty;
      cur.buyAmt += b.buyAmt; cur.sellAmt += b.sellAmt;
      cur.netQty = cur.buyQty - cur.sellQty;
      cur.netAmt = cur.buyAmt - cur.sellAmt;
      byBroker.set(b.brokerId, cur);
    }
  }
  return [...byBroker.values()];
}

/** Top Buyers ranked by GROSS buy quantity. Net shown separately. */
export function topBuyers(brokers: BrokerAgg[], limit = 10): BrokerAgg[] {
  return [...brokers].sort((a, b) => b.buyQty - a.buyQty).slice(0, limit);
}

/** Top Sellers ranked by GROSS sell quantity. Net shown separately. */
export function topSellers(brokers: BrokerAgg[], limit = 10): BrokerAgg[] {
  return [...brokers].sort((a, b) => b.sellQty - a.sellQty).slice(0, limit);
}

export type Concentration = {
  /** Top-2 brokers' gross buy / total gross buy (denominator named). */
  top2BuySharePct: number | null;
  top2SellSharePct: number | null;
  /** Top broker's share of positive net buying. */
  topNetBuySharePct: number | null;
  topNetSellSharePct: number | null;
};

export function concentration(brokers: BrokerAgg[]): Concentration {
  const totalBuy = brokers.reduce((s, b) => s + b.buyQty, 0);
  const totalSell = brokers.reduce((s, b) => s + b.sellQty, 0);
  const posNet = brokers.filter((b) => b.netQty > 0).map((b) => b.netQty).sort((a, b) => b - a);
  const negNet = brokers.filter((b) => b.netQty < 0).map((b) => -b.netQty).sort((a, b) => b - a);
  const sumTop2 = (arr: number[]) => (arr[0] ?? 0) + (arr[1] ?? 0);
  const byBuy = [...brokers].map((b) => b.buyQty).sort((a, b) => b - a);
  const bySell = [...brokers].map((b) => b.sellQty).sort((a, b) => b - a);
  return {
    top2BuySharePct: totalBuy > 0 ? r0((sumTop2(byBuy) / totalBuy) * 100) : null,
    top2SellSharePct: totalSell > 0 ? r0((sumTop2(bySell) / totalSell) * 100) : null,
    topNetBuySharePct: posNet.length ? r0((posNet[0] / posNet.reduce((s, x) => s + x, 0)) * 100) : null,
    topNetSellSharePct: negNet.length ? r0((negNet[0] / negNet.reduce((s, x) => s + x, 0)) * 100) : null,
  };
}

export type ParticipationBalance = {
  buySidePct: number | null;
  sellSidePct: number | null;
  balance: number | null;
  /** Direction label from broker-count balance: neutral is a valid result. */
  lean: "buy-lean" | "sell-lean" | "neutral" | "unavailable";
  note: string;
};

/**
 * Floorsheet identity: per stock-day, total buyQty == total sellQty.
 * Stock-level "net" is therefore always ~0 and meaningless in this
 * market. What DOES carry signal is how many brokers are net buyers
 * vs net sellers, and how concentrated the gross flow is. This helper
 * reports that balance without inventing a net quantity.
 */
export function participationBalance(sessions: SessionFlow[]): ParticipationBalance {
  if (!sessions.length) {
    return { buySidePct: null, sellSidePct: null, balance: null, lean: "unavailable", note: "No sessions." };
  }
  const buyBrokers = sessions.reduce((s, x) => s + x.netBuyers, 0);
  const sellBrokers = sessions.reduce((s, x) => s + x.netSellers, 0);
  const total = buyBrokers + sellBrokers;
  if (total === 0) {
    return { buySidePct: null, sellSidePct: null, balance: null, lean: "unavailable", note: "No directional broker counts." };
  }
  const buySidePct = Math.round((buyBrokers / total) * 10000) / 100;
  const sellSidePct = Math.round((sellBrokers / total) * 10000) / 100;
  const balance = Math.round(((buyBrokers - sellBrokers) / total) * 10000) / 100;
  const lean = balance >= 10 ? "buy-lean" : balance <= -10 ? "sell-lean" : "neutral";
  return { buySidePct, sellSidePct, balance, lean, note: "Broker-count balance. Stock net quantity is ~0 by market construction (every buy has a seller)." };
}

export type OhlcBar = {
  tradeDate: string;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  volume: number | null;
};

export type PriceVolumeConfirm = {
  /** "supports" | "conflicts" | "neutral" | "unavailable" */
  price: "supports" | "conflicts" | "neutral" | "unavailable";
  volume: "supports" | "conflicts" | "neutral" | "unavailable";
  priceChangePct: number | null;
  volumeRatio: number | null;
  note: string;
};

/**
 * Price + volume confirmation for a direction over the session window.
 * Volume null stays unavailable; the caller reduces confidence.
 */
export function priceVolumeConfirm(
  bars: OhlcBar[],
  direction: "ACCUMULATION" | "DISTRIBUTION",
  windowDates: string[],
): PriceVolumeConfirm {
  const inWin = bars.filter((b) => windowDates.includes(b.tradeDate));
  if (inWin.length < 2 || inWin[0].close == null || inWin[inWin.length - 1].close == null) {
    return { price: "unavailable", volume: "unavailable", priceChangePct: null, volumeRatio: null, note: "No price history in the selected window." };
  }
  const first = inWin[0].close!;
  const last = inWin[inWin.length - 1].close!;
  const changePct = first > 0 ? r0(((last - first) / first) * 100) : null;
  let price: PriceVolumeConfirm["price"] = "neutral";
  if (changePct != null) {
    if (direction === "ACCUMULATION") price = changePct >= 0.5 ? "supports" : changePct <= -0.5 ? "conflicts" : "neutral";
    else price = changePct <= -0.5 ? "supports" : changePct >= 0.5 ? "conflicts" : "neutral";
  }
  const vols = inWin.map((b) => b.volume).filter((v): v is number => v != null && v > 0);
  let volume: PriceVolumeConfirm["volume"] = "unavailable";
  let volumeRatio: number | null = null;
  if (vols.length >= 2) {
    const lastVol = vols[vols.length - 1];
    const prior = vols.slice(0, -1);
    const avg = prior.reduce((s, x) => s + x, 0) / prior.length;
    volumeRatio = avg > 0 ? r0(lastVol / avg) : null;
    volume = volumeRatio != null && volumeRatio >= 1.1 ? "supports" : volumeRatio != null && volumeRatio <= 0.7 ? "conflicts" : "neutral";
  }
  return {
    price, volume, priceChangePct: changePct, volumeRatio,
    note: volume === "unavailable" ? "Volume unavailable in window." : "",
  };
}

export type PersistenceInfo = {
  sessions: number;
  alignedSessions: number;
  /** consecutive aligned sessions ending at the last session */
  streak: number;
  phase: "Early Activity" | "Weekly Activity" | "Persistent Activity" | "Sudden Spike" | "Unstable or Rotating Flow" | "None";
  oneDaySpike: boolean;
};

export function persistence(sessions: SessionFlow[], direction: "ACCUMULATION" | "DISTRIBUTION", pb?: ParticipationBalance): PersistenceInfo {
  const aligned = (s: SessionFlow) => {
    if (s.netQty !== 0) return direction === "ACCUMULATION" ? s.netQty > 0 : s.netQty < 0;
    // Floorsheet identity: stock netQty is ~0 by construction. Fall back
    // to that day's broker-count lean so persistence stays measurable.
    if (s.netBuyers === s.netSellers) return false;
    const dayLeanBuy = s.netBuyers > s.netSellers;
    return direction === "ACCUMULATION" ? dayLeanBuy : !dayLeanBuy;
  };
  let streak = 0;
  for (let i = sessions.length - 1; i >= 0; i--) {
    if (aligned(sessions[i])) streak++;
    else break;
  }
  const alignedCount = sessions.filter(aligned).length;
  const n = sessions.length;
  let phase: PersistenceInfo["phase"] = "None";
  if (n === 0) phase = "None";
  else if (streak === 1 && n >= 2 && !aligned(sessions[sessions.length - 2])) {
    // A single aligned day after an opposite day: sudden spike pattern,
    // unless it is the very first session ever observed.
    phase = "Sudden Spike";
  } else if (streak >= 8) phase = "Persistent Activity";
  else if (streak >= 4) phase = "Weekly Activity";
  else if (streak >= 1) phase = "Early Activity";
  // Unstable: direction flips at least twice in the window.
  let flips = 0;
  for (let i = 1; i < n; i++) if (aligned(sessions[i]) !== aligned(sessions[i - 1])) flips++;
  if (flips >= 2 && streak < 3) phase = "Unstable or Rotating Flow";
  return {
    sessions: n,
    alignedSessions: alignedCount,
    streak,
    phase,
    oneDaySpike: phase === "Sudden Spike",
  };
}

export type SectorConfirm = {
  status: "supports" | "conflicts" | "neutral" | "unavailable";
  sector: string | null;
  sectorChangePct: number | null;
  relativeStrengthPct: number | null;
  note: string;
};

export type AdStatus =
  | "CONFIRMED" | "DEVELOPING" | "WEAKENING" | "CONFLICTING"
  | "INVALIDATED" | "INSUFFICIENT EVIDENCE" | "BACKTEST PENDING" | "PENDING DATA";

export type ScoreBreakdown = {
  netPressure: number;
  concentrationPts: number;
  persistencePts: number;
  participation: number;
  priceVolume: number;
  sectorMarket: number;
  total: number;
};

export type PhaseInfo = {
  direction: "ACCUMULATION" | "DISTRIBUTION";
  phaseStart: string | null;
  phaseDurationSessions: number;
  confirmations: number;
  weakeningSessions: number;
  conflictingSessions: number;
  missingSessions: number;
  validSessionsObserved: number;
};

export type DailyDecisionKind =
  | "RECONFIRMED" | "WEAKENING" | "CONFLICTING" | "INVALIDATED"
  | "INSUFFICIENT EVIDENCE" | "PENDING DATA";

/**
 * Walk sessions oldest → newest and replay the phase state machine.
 * Holidays/missing dates never appear in `sessions` (only dates with
 * verified rows), so they cannot break a streak. decisionFor() gives
 * the per-session decision used by both live scoring and history.
 */
export function replayPhase(
  sessions: SessionFlow[],
  direction: "ACCUMULATION" | "DISTRIBUTION",
): {
  phaseStart: string | null;
  durationSessions: number;
  confirmations: number;
  weakeningSessions: number;
  conflictingSessions: number;
  decisions: Array<{ date: string; decision: DailyDecisionKind }>;
} {
  // Per-day lean: nonzero net wins; netQty==0 falls back to broker-count lean.
  const dayLean = (s: SessionFlow): "aligned" | "opposite" | "neutral" => {
    if (s.netQty !== 0) {
      const buy = direction === "ACCUMULATION" ? s.netQty > 0 : s.netQty < 0;
      return buy ? "aligned" : "opposite";
    }
    if (s.netBuyers === s.netSellers) return "neutral";
    const dayBuy = s.netBuyers > s.netSellers;
    return (direction === "ACCUMULATION" ? dayBuy : !dayBuy) ? "aligned" : "opposite";
  };
  const aligned = (s: SessionFlow) => dayLean(s) === "aligned";
  const opposite = (s: SessionFlow) => dayLean(s) === "opposite";
  const neutral = (s: SessionFlow) => dayLean(s) === "neutral";
  let phaseStart: string | null = null;
  let confirmations = 0;
  let weakening = 0;
  let conflicting = 0;
  const decisions: Array<{ date: string; decision: DailyDecisionKind }> = [];
  for (let i = 0; i < sessions.length; i++) {
    const s = sessions[i];
    if (neutral(s)) {
      decisions.push({ date: s.date, decision: "INSUFFICIENT EVIDENCE" });
      if (phaseStart) conflicting++;
      continue;
    }
    if (aligned(s)) {
      if (phaseStart == null) phaseStart = s.date;
      confirmations++;
      decisions.push({ date: s.date, decision: "RECONFIRMED" });
    } else if (opposite(s)) {
      if (phaseStart != null) {
        // One opposite session weakens; two in a row invalidate. A much
        // larger opposite flow on one session also conflicts hard.
        const prevOpp = i > 0 && opposite(sessions[i - 1]);
        const prevAligned = i > 0 && aligned(sessions[i - 1]);
        if (prevOpp) {
          decisions.push({ date: s.date, decision: "INVALIDATED" });
          phaseStart = null;
          confirmations = 0;
        } else if (prevAligned) {
          decisions.push({ date: s.date, decision: "WEAKENING" });
          weakening++;
        } else {
          decisions.push({ date: s.date, decision: "CONFLICTING" });
          conflicting++;
        }
      } else {
        decisions.push({ date: s.date, decision: "CONFLICTING" });
      }
    }
  }
  const lastAlignedIdx = [...sessions].map((s, i) => (aligned(s) ? i : -1)).filter((i) => i >= 0).pop();
  const duration = phaseStart != null && lastAlignedIdx != null
    ? sessions.length - sessions.findIndex((s) => s.date >= phaseStart)
    : 0;
  return {
    phaseStart: duration > 0 ? phaseStart : null,
    durationSessions: duration,
    confirmations: duration > 0 ? confirmations : 0,
    weakeningSessions: weakening,
    conflictingSessions: conflicting,
    decisions,
  };
}

export type StockAnalysisInput = {
  symbol: string;
  sessions: SessionFlow[];
  direction: "ACCUMULATION" | "DISTRIBUTION";
  pv: PriceVolumeConfirm;
  sector: SectorConfirm;
  participation: ParticipationBalance;
  marketChangePct: number | null;
  hasBacktest: boolean;
  latestIsStale: boolean;
};

export type StockAnalysis = {
  symbol: string;
  direction: "ACCUMULATION" | "DISTRIBUTION";
  score: ScoreBreakdown;
  confidence: number;
  status: AdStatus;
  qualified: boolean;
  /** Why this stock is not in the qualified list (empty when qualified).
   *  Plain labels the panel shows verbatim so an empty window explains
   *  itself instead of looking broken. */
  rejectReasons: string[];
  phase: PersistenceInfo;
  phaseInfo: PhaseInfo;
  pv: PriceVolumeConfirm;
  sector: SectorConfirm;
  participation: ParticipationBalance;
  marketChangePct: number | null;
  concentration: Concentration;
  grossBuyQty: number;
  grossSellQty: number;
  netQty: number;
  grossBuyAmt: number;
  grossSellAmt: number;
  netAmt: number;
  sessionsObserved: number;
  backtestStatus: string;
  scoreBand: string;
};

function scoreBand(total: number): string {
  if (total >= 85) return "Very Strong";
  if (total >= 70) return "Strong";
  if (total >= 55) return "Developing";
  if (total >= 40) return "Neutral / Mixed";
  return "Weak";
}

/**
 * Score one stock in one direction over the supplied sessions.
 * Weights: net pressure 25, concentration 15, persistence 20,
 * participation/rotation 10, price+volume 15, sector+market 15.
 */
export function scoreStock(input: StockAnalysisInput): StockAnalysis {
  const { sessions, direction, pv, sector } = input;
  const sign = direction === "ACCUMULATION" ? 1 : -1;
  const grossBuyQty = sessions.reduce((s, x) => s + x.grossBuyQty, 0);
  const grossSellQty = sessions.reduce((s, x) => s + x.grossSellQty, 0);
  const grossBuyAmt = sessions.reduce((s, x) => s + x.grossBuyAmt, 0);
  const grossSellAmt = sessions.reduce((s, x) => s + x.grossSellAmt, 0);
  const netQty = grossBuyQty - grossSellQty;
  const pbEarly: ParticipationBalance = input.participation;
  const netAmt = grossBuyAmt - grossSellAmt;
  const grossQty = grossBuyQty + grossSellQty;

  const brokers = aggregateBrokerPeriod(sessions);
  const conc = concentration(brokers);
  const pers = persistence(sessions, direction, pbEarly);
  const replay = replayPhase(sessions, direction);

  // 1) Participation pressure (25): broker-count balance in the trade
  //    direction. Stock net quantity is unusable here (floorsheet
  //    identity forces it to ~0), so the spec weight is applied to the
  //    directional participation balance instead, and labelled as such.
  const alignedSessions = sessions.filter((s) => {
    if (s.netQty !== 0) return direction === "ACCUMULATION" ? s.netQty > 0 : s.netQty < 0;
    if (s.netBuyers === s.netSellers) return false;
    const dayBuy = s.netBuyers > s.netSellers;
    return direction === "ACCUMULATION" ? dayBuy : !dayBuy;
  }).length;
  const pb: ParticipationBalance = pbEarly;
  const dirBalance = direction === "ACCUMULATION" ? (pb.balance ?? 0) : -(pb.balance ?? 0);
  const netPressure = r0(25 * clamp01((dirBalance + 100) / 200 * 1.2));

  // 2) Concentration (15): top-2 gross share in the trade direction.
  //    High concentration earns points but confidence is reduced in step 7
  //    because exit/liquidity risk rises. Denominator is named in output.
  const concShare = direction === "ACCUMULATION" ? conc.top2BuySharePct : conc.top2SellSharePct;
  const concentrationPts = concShare == null ? 0 : r0(15 * clamp01(concShare / 60));

  // 3) Persistence (20): aligned-session ratio plus streak.
  const persistencePts = sessions.length
    ? r0(20 * clamp01(0.6 * (alignedSessions / sessions.length) + 0.4 * Math.min(1, Math.max(pers.streak, replay.confirmations) / 3)))
    : 0;

  // 4) Participation & rotation (10): broad participation in the aligned
  //    direction, penalised when the same brokers flip sign day to day.
  const lastDay = sessions[sessions.length - 1];
  let participation = 0;
  if (lastDay) {
    const alignedBrokers = direction === "ACCUMULATION" ? lastDay.netBuyers : lastDay.netSellers;
    const totalBrokers = Math.max(1, lastDay.brokers.length);
    participation = r0(10 * clamp01(alignedBrokers / totalBrokers));
  }
  let flips = 0;
  let pairs = 0;
  for (let i = 1; i < sessions.length; i++) {
    const prev = new Map(sessions[i - 1].brokers.map((b) => [b.brokerId, b.netQty]));
    for (const b of sessions[i].brokers) {
      const p = prev.get(b.brokerId);
      if (p == null || p === 0 || b.netQty === 0) continue;
      pairs++;
      if (Math.sign(p) !== Math.sign(b.netQty)) flips++;
    }
  }
  const rotationPenalty = pairs > 0 ? flips / pairs : 0;
  participation = r0(participation * (1 - 0.5 * rotationPenalty));

  // 5) Price + volume (15)
  let priceVolume = 0;
  if (pv.price === "supports") priceVolume += 9;
  else if (pv.price === "neutral") priceVolume += 4;
  if (pv.volume === "supports") priceVolume += 6;
  else if (pv.volume === "neutral") priceVolume += 3;

  // 6) Sector + market (15)
  let sectorMarket = 0;
  if (sector.status === "supports") sectorMarket += 10;
  else if (sector.status === "neutral") sectorMarket += 5;
  const mkt = input.marketChangePct;
  if (mkt != null) {
    const mktSupports = direction === "ACCUMULATION" ? mkt >= -0.3 : mkt <= 0.3;
    sectorMarket += mktSupports ? 5 : 2;
  }

  const total = Math.round(netPressure + concentrationPts + persistencePts + participation + priceVolume + sectorMarket);
  const score: ScoreBreakdown = {
    netPressure, concentrationPts, persistencePts, participation,
    priceVolume, sectorMarket, total: Math.max(0, Math.min(100, total)),
  };

  // Confidence: evidence completeness + consistency. Separate from score.
  let confidence = 100;
  if (sessions.length < 3) confidence -= 25;
  if (pv.volume === "unavailable") confidence -= 15;
  if (pv.price === "unavailable") confidence -= 15;
  if (sector.status === "unavailable") confidence -= 15;
  if (rotationPenalty > 0.5) confidence -= 10;
  if ((concShare ?? 0) > 70) confidence -= 10; // concentrated: exit risk
  if (input.latestIsStale) confidence -= 10;
  confidence = Math.max(0, Math.min(100, Math.round(confidence)));

  // Status machine. CONFIRMED needs streak + evidence + backtest.
  const lastDecision = replay.decisions[replay.decisions.length - 1]?.decision;
  let status: AdStatus;
  if (input.latestIsStale && sessions.length === 0) status = "PENDING DATA";
  else if (sessions.length < 2) status = "INSUFFICIENT EVIDENCE";
  else if (lastDecision === "INVALIDATED") status = "INVALIDATED";
  else if (pers.phase === "Unstable or Rotating Flow" || (pv.price === "conflicts" && pers.streak < 2)) status = "CONFLICTING";
  else if (lastDecision === "WEAKENING" || pers.streak === 0) status = "WEAKENING";
  else if (Math.max(pers.streak, replay.confirmations) < 3) status = "DEVELOPING";
  else if (!input.hasBacktest) status = "BACKTEST PENDING";
  else if (score.total >= 55 && confidence >= 50 && pv.price !== "conflicts") status = "CONFIRMED";
  else status = "DEVELOPING";

  const qualified =
    status !== "INVALIDATED" &&
    status !== "CONFLICTING" &&
    status !== "INSUFFICIENT EVIDENCE" &&
    status !== "PENDING DATA" &&
    score.total >= 55 &&
    Math.max(pers.streak, replay.confirmations) >= 2 &&
    !pers.oneDaySpike &&
    (sign * netQty > 0 || dirBalance >= 10);

  // Named reasons, in the order a reader would ask. This is the user-
  // visible fix for "nothing shows": the panel can finally say why.
  const rejectReasons: string[] = [];
  if (!qualified) {
    if (sessions.length < 2) rejectReasons.push("Needs 2+ sessions — Today is a single session, so nothing can qualify yet");
    if (score.total < 55) rejectReasons.push(`Score ${score.total} is below 55`);
    if (Math.max(pers.streak, replay.confirmations) < 2) rejectReasons.push(`Only ${Math.max(pers.streak, replay.confirmations)} confirmation(s) — needs 2+`);
    if (pers.oneDaySpike) rejectReasons.push("One-day spike — not sustained");
    if (!(sign * netQty > 0 || dirBalance >= 10)) {
      rejectReasons.push(
        dirBalance >= 0 || dirBalance <= 0
          ? `Broker balance ${pb.balance ?? "—"}% is not leaning ${direction === "ACCUMULATION" ? "buy-side" : "sell-side"}`
          : "No directional lean",
      );
    }
    if (status === "INVALIDATED") rejectReasons.push("Invalidated — two opposite sessions in a row");
    else if (status === "CONFLICTING") rejectReasons.push("Conflicting — price/move disagrees with broker flow");
    else if (status === "INSUFFICIENT EVIDENCE") rejectReasons.push("Insufficient evidence in this window");
    else if (status === "PENDING DATA") rejectReasons.push("Pending verified data");
    else if (status === "WEAKENING") rejectReasons.push("Weakening — last session turned");
  }

  return {
    symbol: input.symbol,
    direction,
    score,
    confidence,
    status,
    qualified,
    rejectReasons,
    phase: pers,
    phaseInfo: {
      direction,
      phaseStart: replay.phaseStart,
      phaseDurationSessions: replay.durationSessions,
      confirmations: replay.confirmations,
      weakeningSessions: replay.weakeningSessions,
      conflictingSessions: replay.conflictingSessions,
      missingSessions: 0,
      validSessionsObserved: sessions.length,
    },
    pv,
    sector,
    participation: pb,
    marketChangePct: input.marketChangePct,
    concentration: conc,
    grossBuyQty, grossSellQty, netQty, grossBuyAmt, grossSellAmt, netAmt,
    sessionsObserved: sessions.length,
    backtestStatus: input.hasBacktest ? "VALIDATED" : "BACKTEST PENDING",
    scoreBand: scoreBand(score.total),
  };
}

/** Stable snapshot identity. Same rows in → same hash out. */
export function snapshotHash(symbol: string, rows: BrokerRow[]): string {
  let h = 5381;
  const mix = (n: number) => { h = ((h * 33) ^ (n | 0)) >>> 0; };
  const mixS = (str: string) => { for (let i = 0; i < str.length; i++) mix(str.charCodeAt(i)); };
  mixS(symbol);
  const sorted = [...rows].sort((a, b) =>
    a.tradeDate === b.tradeDate
      ? a.brokerId < b.brokerId ? -1 : a.brokerId > b.brokerId ? 1 : 0
      : a.tradeDate < b.tradeDate ? -1 : 1,
  );
  for (const r of sorted) {
    mixS(r.tradeDate); mixS(r.brokerId);
    mix(Math.round(r.buyQty)); mix(Math.round(r.sellQty));
    mix(Math.round(r.buyAmt)); mix(Math.round(r.sellAmt));
  }
  return `${symbol}:${sorted.length}:${(h >>> 0).toString(16)}`;
}


/** Directional broker-count balance per symbol, for fast pre-ranking.
 *  Stock netQty is always ~0 (floorsheet identity), so pre-ranking by
 *  net/gross pushed every candidate to ~0 share and the strongly
 *  leaning stocks never reached scoring. This ranks by the same
 *  signed balance the engine scores. */
export function directionalBalanceBySymbol(
  rows: BrokerRow[],
  direction: "ACCUMULATION" | "DISTRIBUTION",
): Array<{ symbol: string; dirBalance: number; grossQty: number }> {
  const sign = direction === "ACCUMULATION" ? 1 : -1;
  const bySym = new Map<string, { buyBrokers: number; sellBrokers: number; grossQty: number }>();
  const sessionsBySym = new Map<string, SessionFlow[]>();
  for (const r of rows) {
    const arr = sessionsBySym.get(r.stockSymbol);
    if (!arr) sessionsBySym.set(r.stockSymbol, []);
  }
  for (const sym of sessionsBySym.keys()) {
    const sessions = aggregateBySession(rows, sym);
    const buyBrokers = sessions.reduce((s2, x) => s2 + x.netBuyers, 0);
    const sellBrokers = sessions.reduce((s2, x) => s2 + x.netSellers, 0);
    const total = buyBrokers + sellBrokers;
    const balance = total > 0 ? ((buyBrokers - sellBrokers) / total) * 100 : 0;
    const grossQty = sessions.reduce((s2, x) => s2 + x.grossBuyQty + x.grossSellQty, 0);
    bySym.set(sym, { buyBrokers, sellBrokers, grossQty });
    void bySym;
  }
  return [...bySym.entries()]
    .map(([symbol, v]) => {
      const total = v.buyBrokers + v.sellBrokers;
      const balance = total > 0 ? ((v.buyBrokers - v.sellBrokers) / total) * 100 : 0;
      return { symbol, dirBalance: Math.round(sign * balance * 100) / 100, grossQty: v.grossQty };
    })
    .sort((a, b) => b.dirBalance - a.dirBalance || b.grossQty - a.grossQty);
}
