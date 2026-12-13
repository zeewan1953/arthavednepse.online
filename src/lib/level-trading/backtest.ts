// ─── Walk-forward backtest for the Level Trading rulebook ───────────────────
// For every historical day after the warm-up the SAME trigger and zone code
// that makes today's pick is applied using only bars up to that day. Outcomes
// are read from later bars. Costs use the verified market-rules file:
// brokerage slabs + SEBON + DP + CGT + slippage, and limit-locked days cannot
// fill a stop.

import { COST_CONFIG, STRATEGY_CONFIG, type StrategyConfig } from "./config";
import { capitalGainsTax, calcTradeFees, isLimitLock } from "./marketRules";
import { atr, isRising, returnPct, sma } from "./indicators";
import { computeLevels, detectTrigger, regimeOf } from "./rules";
import type { Bar, PickBacktest } from "./types";

export type Trade = {
  symbol: string;
  signalDate: string;
  entryDate: string;
  entryRef: number;
  entry: number;
  stop: number;
  targetT1: number;
  exitDate: string;
  exit: number;
  outcome: "T1" | "T2" | "stop" | "time" | "signal";
  daysHeld: number;
  rMultiple: number;
  netPct: number;
  /** Real costs of this round trip (Rs for a 100-share lot). */
  cost: { brokerRs: number; sebonRs: number; dpRs: number; cgtRs: number; cgtPct: number; slippageRs: number };
  /** True when a circuit-locked day sat between entry and exit. */
  gapRisk: boolean;
  regime: "bull" | "bear" | "choppy" | "unknown";
  sector: string | null;
  liquidityBand: "low" | "mid" | "high";
};

export type CostDetail = ReturnType<typeof tradeCostDetail>;

/**
 * One round trip: entry at the buy-zone high with slippage, exit with
 * slippage, brokerage both sides, SEBON both sides, DP both sides and CGT on
 * the gain at the rate of the SALE date. Calculated once, never twice.
 */
export function tradeCostDetail(entry: number, exit: number, daysHeld: number, saleDate: string, qty = 100) {
  const slip = COST_CONFIG.slippagePerSidePct / 100;
  const e = entry * (1 + slip);
  const x = exit * (1 - slip);
  const buy = calcTradeFees(qty, e);
  const sell = calcTradeFees(qty, x);
  const cgt = capitalGainsTax({ gainRs: Math.max(0, (x - e) * qty), holdingDays: daysHeld, saleDate, institution: COST_CONFIG.institution });
  const cost = e * qty + buy.total;
  const proceeds = x * qty - sell.total - cgt.taxRs;
  const netPct = cost > 0 ? ((proceeds - cost) / cost) * 100 : 0;
  return {
    netPct,
    cost: {
      brokerRs: Math.round((buy.brokerComm + sell.brokerComm) * 100) / 100,
      sebonRs: Math.round((buy.sebonFee + sell.sebonFee) * 100) / 100,
      dpRs: buy.dpFee + sell.dpFee,
      cgtRs: cgt.taxRs,
      cgtPct: cgt.pct,
      slippageRs: Math.round((entry * slip + exit * slip) * qty * 100) / 100,
    },
  };
}

/** Net % of one round trip after every real cost. */
export function netTradePct(entry: number, exit: number, daysHeld: number, saleDate = new Date().toISOString().slice(0, 10), qty = 100): number {
  return tradeCostDetail(entry, exit, daysHeld, saleDate, qty).netPct;
}

export type WalkOptions = {
  cfg?: StrategyConfig;
  /** Minimum history before the first evaluation (rulebook needs 260). */
  warmup?: number;
  sector?: string | null;
  /** Extra ATR multiplier used by the ±20% sensitivity runs. */
  stopAtrMultiplier?: number;
  minHoldDays?: number;
  /** Optional counters filled in while walking (signals, gate-open days). */
  meta?: { days: number; regimeOpenDays: number; signals: number };
};

/**
 * One symbol, walk-forward. No peeking: `detectTrigger` and `computeLevels`
 * only see `bars[0..i]`, and the outcome loop only reads `bars[i+1..]`.
 */
export function walkForwardSymbol(bars: Bar[], indexBars: Bar[], opts: WalkOptions = {}): Trade[] {
  const cfg = opts.cfg ?? STRATEGY_CONFIG;
  const warmup = opts.warmup ?? cfg.universe.minHistoryDays;
  const minHold = opts.minHoldDays ?? cfg.exits.minHoldTradingDays;
  const trades: Trade[] = [];
  if (bars.length <= warmup + 10) return trades;

  // Regime for every date, computed ONCE from index bars up to that date.
  const idxCleaned = indexBars.filter((b) => b.close > 0).sort((a, b) => a.date.localeCompare(b.date));
  const regimeByDate = new Map<string, ReturnType<typeof regimeOf>>();
  for (let k = 0; k < idxCleaned.length; k++) {
    const upto = idxCleaned.slice(0, k + 1);
    if (upto.length < cfg.regime.smaSlow + cfg.regime.slopeLookback) continue;
    regimeByDate.set(upto[upto.length - 1].date, regimeOf(upto, cfg));
  }
  const regimeOn = (date: string) => {
    let found: ReturnType<typeof regimeOf> | null = null;
    for (const [d, r] of regimeByDate) {
      if (d <= date) found = r;
      else break;
    }
    return found;
  };

  for (let i = warmup; i < bars.length - 1; i++) {
    const date = bars[i].date;
    const upto = bars.slice(0, i + 1);
    const regime = regimeOn(date);
    if (opts.meta) {
      opts.meta.days++;
      if (regime?.pass) opts.meta.regimeOpenDays++;
    }
    if (!regime || !regime.pass) continue; // R1 is a hard gate in the backtest too.

    const closes = upto.map((b) => b.close);
    const s50 = sma(closes, cfg.leader.smaFast);
    const s200 = sma(closes, cfg.leader.smaSlow);
    const rising = isRising(closes, cfg.leader.smaSlow, cfg.leader.slopeLookback);
    const retShort = returnPct(closes, cfg.leader.returnShortDays);
    const idxCloses = idxCleaned.filter((b) => b.date <= date).map((b) => b.close);
    const idxRet = returnPct(idxCloses, cfg.leader.returnShortDays);
    const high52 = Math.max(...upto.slice(-250).map((b) => b.high));
    if (s50 === null || s200 === null || rising !== true) continue;
    if (!(bars[i].close > s50 && bars[i].close > s200)) continue;
    if (retShort === null || idxRet === null || retShort <= idxRet) continue;
    if (high52 > 0 && ((high52 - bars[i].close) / high52) * 100 > cfg.leader.maxDistanceFrom52wHighPct) continue;

    // A signal that prints on a limit-locked day cannot be entered at that
    // price: the stock is locked at the band, so the fill is not real.
    if (isLimitLock(bars[i - 1].close, bars[i].close)) continue;

    const trigger = detectTrigger(upto, cfg);
    if (!trigger) continue;
    if (opts.meta) opts.meta.signals++;
    const levels = computeLevels(upto, trigger, cfg);
    if (levels.rewardRiskT1 === null || levels.rewardRiskT1 < cfg.risk.minRewardRiskT1) continue;
    if (levels.riskPerShare / levels.entryRef > cfg.risk.maxStopPct / 100) continue;

    const entry = levels.entryRef;
    const stop = levels.stopZone.high;
    const t1 = levels.targets.T1;
    const t2 = levels.targets.T2;
    let exit: { price: number; outcome: Trade["outcome"]; date: string; days: number } | null = null;
    let lastClose = bars[i].close;
    let gapRisk = false;
    for (let j = i + 1; j < bars.length; j++) {
      const b = bars[j];
      lastClose = b.close;
      const held = j - i;
      const locked = j > 0 && isLimitLock(bars[j - 1].close, b.close);
      if (locked) gapRisk = true;
      // A stop may not fill on a limit-locked day (real gap risk).
      if (b.low <= stop && !locked) {
        exit = { price: stop, outcome: "stop", date: b.date, days: held };
        break;
      }
      if (held >= minHold) {
        if (b.high >= t2) {
          exit = { price: t2, outcome: "T2", date: b.date, days: held };
          break;
        }
        if (b.high >= t1) {
          exit = { price: t1, outcome: "T1", date: b.date, days: held };
          break;
        }
      }
      if (held >= cfg.exits.timeStopDays) {
        exit = { price: b.close, outcome: "time", date: b.date, days: held };
        break;
      }
      // R7: exit when the regime gate turns off.
      const r = regimeOn(b.date);
      if (r && !r.pass) {
        exit = { price: b.close, outcome: "signal", date: b.date, days: held };
        break;
      }
    }
    if (!exit) {
      exit = { price: lastClose, outcome: "time", date: bars[bars.length - 1].date, days: bars.length - 1 - i };
    }

    const avgTurnover = upto.slice(-20).reduce((s, b) => s + b.close * b.volume, 0) / 20;
    const costs = tradeCostDetail(entry, exit.price, exit.days, exit.date);
    const riskPerShare = Math.max(0.01, entry - stop);
    trades.push({
      symbol: "",
      signalDate: date,
      entryDate: date,
      entryRef: Math.round(levels.entryRef * 100) / 100,
      entry: Math.round(entry * 100) / 100,
      stop: Math.round(stop * 100) / 100,
      targetT1: Math.round(t1 * 100) / 100,
      exitDate: exit.date,
      exit: Math.round(exit.price * 100) / 100,
      outcome: exit.outcome,
      daysHeld: exit.days,
      rMultiple: Math.round(((exit.price - entry) / riskPerShare) * 100) / 100,
      netPct: Math.round(costs.netPct * 100) / 100,
      cost: costs.cost,
      gapRisk,
      regime: regime.name,
      sector: opts.sector ?? null,
      liquidityBand: avgTurnover >= 5_000_000 ? "high" : avgTurnover >= 1_000_000 ? "mid" : "low",
    });
  }
  return trades;
}

export type Stats = {
  trades: number;
  winRatePct: number | null;
  expectancyPct: number | null;
  avgWinPct: number | null;
  avgLossPct: number | null;
  profitFactor: number | null;
  maxDrawdownPct: number | null;
  avgHoldDays: number | null;
  hitRateT1Pct: number | null;
  hitRateT2Pct: number | null;
  stopRatePct: number | null;
};

export function statsOf(trades: Trade[]): Stats {
  const n = trades.length;
  if (!n) {
    return { trades: 0, winRatePct: null, expectancyPct: null, avgWinPct: null, avgLossPct: null, profitFactor: null, maxDrawdownPct: null, avgHoldDays: null, hitRateT1Pct: null, hitRateT2Pct: null, stopRatePct: null };
  }
  const r2 = (x: number) => Math.round(x * 100) / 100;
  const wins = trades.filter((t) => t.netPct > 0);
  const losses = trades.filter((t) => t.netPct <= 0);
  const grossWin = wins.reduce((s, t) => s + t.netPct, 0);
  const grossLoss = Math.abs(losses.reduce((s, t) => s + t.netPct, 0));
  // Compounded equity curve: percentages multiply, they do not add.
  let equity = 1;
  let peak = 1;
  let dd = 0;
  for (const t of trades) {
    equity *= 1 + t.netPct / 100;
    peak = Math.max(peak, equity);
    dd = Math.min(dd, equity / peak - 1);
  }
  return {
    trades: n,
    winRatePct: r2((wins.length / n) * 100),
    expectancyPct: r2(grossWin / n - grossLoss / n),
    avgWinPct: wins.length ? r2(grossWin / wins.length) : null,
    avgLossPct: losses.length ? r2(-grossLoss / losses.length) : null,
    profitFactor: grossLoss > 0 ? r2(grossWin / grossLoss) : null,
    maxDrawdownPct: r2(Math.abs(dd)),
    avgHoldDays: r2(trades.reduce((s, t) => s + t.daysHeld, 0) / n),
    hitRateT1Pct: r2((trades.filter((t) => t.outcome === "T1" || t.outcome === "T2").length / n) * 100),
    hitRateT2Pct: r2((trades.filter((t) => t.outcome === "T2").length / n) * 100),
    stopRatePct: r2((trades.filter((t) => t.outcome === "stop").length / n) * 100),
  };
}

/** Evidence block for one symbol: out-of-sample only (last 40% of trades). */
export function pickEvidence(symbol: string, bars: Bar[], indexBars: Bar[], cfg: StrategyConfig = STRATEGY_CONFIG): PickBacktest {
  const all = walkForwardSymbol(bars, indexBars, { cfg });
  for (const t of all) t.symbol = symbol;
  const split = Math.floor(all.length * 0.6);
  const test = all.slice(split);
  const s = statsOf(test);
  const validated = test.length >= cfg.abstain.minBacktestSamples;
  return {
    setupType: "regime-gated-trend-leader",
    trades: test.length,
    winRatePct: validated ? s.winRatePct : null,
    expectancyPct: validated ? s.expectancyPct : null,
    profitFactor: validated ? s.profitFactor : null,
    maxDrawdownPct: validated ? s.maxDrawdownPct : null,
    avgHoldDays: validated ? s.avgHoldDays : null,
    hitRateT1Pct: validated ? s.hitRateT1Pct : null,
    hitRateT2Pct: validated ? s.hitRateT2Pct : null,
    note_ne: validated
      ? `विगतका ${test.length} वटा परीक्षण कारोबारमा नापिएको (नमुना बाहिरको अवधि)।`
      : `पर्याप्त विगतका नमुना छैनन् (${test.length} मात्र, कम्तीमा ${cfg.abstain.minBacktestSamples} चाहिन्छ) — विश्वास जाँच भएको छैन।`,
  };
}

/** Monte Carlo: reshuffle trade order and report the drawdown distribution. */
export function monteCarlo(trades: Trade[], runs = 500, seed = 42): { p5DD: number | null; medianDD: number | null; worstDD: number | null } {
  if (trades.length < 10) return { p5DD: null, medianDD: null, worstDD: null };
  let s = seed;
  const rand = () => {
    s = (s * 1_103_515_245 + 12_345) % 2_147_483_648;
    return s / 2_147_483_648;
  };
  const dds: number[] = [];
  for (let r = 0; r < runs; r++) {
    const arr = [...trades];
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    let cum = 0;
    let peak = 0;
    let dd = 0;
    for (const t of arr) {
      cum += t.netPct;
      peak = Math.max(peak, cum);
      dd = Math.min(dd, cum - peak);
    }
    dds.push(Math.abs(dd));
  }
  dds.sort((a, b) => a - b);
  const pick = (p: number) => Math.round(dds[Math.min(dds.length - 1, Math.floor(p * dds.length))] * 100) / 100;
  return { p5DD: pick(0.95), medianDD: pick(0.5), worstDD: pick(0.99) };
}

/** Benchmark: equal-weight buy & hold of the same symbols over the same window. */
export function buyAndHold(symbolBars: Array<{ bars: Bar[] }>): number | null {
  const returns: number[] = [];
  for (const { bars } of symbolBars) {
    if (bars.length < 2) continue;
    const first = bars[0].close;
    const last = bars[bars.length - 1].close;
    if (first > 0) returns.push((last / first - 1) * 100);
  }
  if (!returns.length) return null;
  return Math.round((returns.reduce((s, v) => s + v, 0) / returns.length) * 100) / 100;
}

/** Index buy & hold over the same window. */
export function indexHold(indexBars: Bar[]): number | null {
  if (indexBars.length < 2) return null;
  const a = indexBars[0].close;
  const b = indexBars[indexBars.length - 1].close;
  return a > 0 ? Math.round((b / a - 1) * 10000) / 100 : null;
}

export function atrOfBar(bars: Bar[]): number | null {
  return atr(bars, 14);
}
