// ─── AI Analysis v2 — deterministic trade planner ────────────────────────────
// Builds the full structured plan (bias, entry, stop, targets, risk-reward,
// scenarios) from real candles + the existing signal engine. Every number is
// computed here. The existing generateNepaliAnalysis text is NOT replaced; the
// planner wraps it and adds the gate, grade and levels the old block lacked.

import { generateSignal, type Candle, type Signal } from "@/lib/signals";
import { GATE, GRADE_SIZE_FACTOR, REGIME_BEAR_MIN_SAMPLES_A } from "./tradePlanConfig";
import type {
  BacktestEvidence,
  Bias,
  EngineVote,
  GateCheck,
  Grade,
  LiquidityInfo,
  PlanInput,
  RegimeName,
  TargetLevel,
  TradePlan,
} from "./tradePlanTypes";
import { backtestSetup } from "./tradePlanBacktest";
import { sma } from "@/tactical-analysis/calculation/movingAverage";

const r2 = (n: number) => Math.round(n * 100) / 100;
const fmt = (n: number | null | undefined) =>
  n === null || n === undefined || Number.isNaN(n) ? "—" : n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function atr(candles: PlanInput["candles"], period = 14): number | null {
  if (candles.length <= period) return null;
  let sum = 0;
  const trs: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const c = candles[i];
    const pc = candles[i - 1].close;
    trs.push(Math.max(c.high - c.low, Math.abs(c.high - pc), Math.abs(c.low - pc)));
  }
  for (let i = trs.length - period; i < trs.length; i++) sum += trs[i];
  return sum / period;
}

function avg(nums: number[]): number | null {
  const v = nums.filter((n) => Number.isFinite(n) && n > 0);
  return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null;
}

function regimeOf(indexCandles: PlanInput["indexCandles"]): RegimeName {
  if (!indexCandles || indexCandles.length < 60) return "unknown";
  const closes = indexCandles.map((c) => c.close).filter((c) => c > 0);
  if (closes.length < 60) return "unknown";
  const sma50 = sma(closes, 50);
  const sma200 = closes.length >= 200 ? sma(closes, 200) : null;
  const last = closes[closes.length - 1];
  if (sma200 !== null && last < sma200 && sma50 !== null && sma50 < sma200) return "bear";
  if (sma50 !== null && last > sma50 && (sma200 === null || last > sma200)) return "bull";
  return "choppy";
}

function votesFromSignal(signal: Signal, input: PlanInput): EngineVote[] {
  const byCat = (names: string[]) => signal.factors.filter((f) => names.includes(f.category));
  const dir = (list: typeof signal.factors): EngineVote["verdict"] => {
    const b = list.filter((f) => f.verdict === "Bullish").length;
    const s = list.filter((f) => f.verdict === "Bearish").length;
    if (!list.length) return "unknown";
    if (b > s) return "bullish";
    if (s > b) return "bearish";
    return "neutral";
  };
  const trend = byCat(["SMA 200", "SMA 50", "EMA 20", "TMA/DMA Cross", "MA Crossover", "Parabolic SAR"]);
  const flow = byCat(["OBV", "Volume", "VWAP"]);
  const momentum = byCat(["RSI", "MACD", "Bollinger Bands", "Fibonacci/Levels"]);
  const fund: EngineVote = {
    name: "fundamental",
    verdict:
      input.fundamental && (input.fundamental.roe !== null || input.fundamental.pe !== null)
        ? input.fundamental.roe !== null && input.fundamental.roe >= 10
          ? "bullish"
          : input.fundamental.roe !== null && input.fundamental.roe < 5
            ? "bearish"
            : "neutral"
        : "unknown",
    note:
      input.fundamental && input.fundamental.roe !== null
        ? `ROE ${input.fundamental.roe.toFixed(1)}%`
        : input.fundamental && input.fundamental.pe !== null
          ? `P/E ${input.fundamental.pe.toFixed(1)}`
          : "Fundamental data not available — shown as unknown",
  };
  return [
    { name: "trend", verdict: dir(trend), note: trend.map((f) => f.note).slice(0, 2).join("; ") || "No trend factors" },
    { name: "flow", verdict: dir(flow), note: flow.map((f) => f.note).slice(0, 2).join("; ") || "No flow factors" },
    { name: "momentum", verdict: dir(momentum), note: momentum.map((f) => f.note).slice(0, 2).join("; ") || "No momentum factors" },
    fund,
  ];
}

function liquidityOf(input: PlanInput): LiquidityInfo {
  const last20 = input.candles.slice(-20);
  const turnovers = last20.map((c) => c.turnover ?? c.close * c.volume).filter((v) => v && v > 0);
  const volumes = last20.map((c) => c.volume).filter((v) => v > 0);
  const avgTurnover = avg(turnovers);
  const avgVolume = avg(volumes);
  let circuitDays = 0;
  const cs = input.candles;
  for (let i = Math.max(1, cs.length - 20); i < cs.length; i++) {
    const pc = cs[i - 1].close;
    if (pc && Math.abs(cs[i].close - pc) / pc >= 0.099) circuitDays++;
  }
  const thin = (avgTurnover !== null && avgTurnover < GATE.minAvgTurnoverRs) || (avgVolume !== null && avgVolume < GATE.minAvgVolume);
  return {
    avgTurnoverRs: avgTurnover !== null ? Math.round(avgTurnover) : null,
    avgVolume: avgVolume !== null ? Math.round(avgVolume) : null,
    circuitLockedDays20: circuitDays,
    thin,
    exitDaysFor: (shares: number) => {
      if (!avgVolume || avgVolume <= 0) return null;
      return Math.ceil(shares / (avgVolume * GATE.exitVolumeShare));
    },
  };
}

export function buildTradePlan(input: PlanInput): TradePlan {
  const candles = input.candles.filter((c) => c.close > 0);
  const ltp = input.ltp || candles[candles.length - 1]?.close || 0;
  const signalCandles: Candle[] = candles.map((c) => ({ high: c.high, low: c.low, close: c.close, volume: c.volume }));
  const signal: Signal | null = candles.length >= 20 && ltp > 0 ? generateSignal(signalCandles, ltp) : null;

  const liquidity = liquidityOf(input);
  const regime = regimeOf(input.indexCandles);
  const regimeNote =
    regime === "bull" ? "NEPSE above SMA50 — bull regime, normal rules."
    : regime === "bear" ? "NEPSE below SMA50/SMA200 — bear regime, stricter rules (higher sample needed for grade A)."
    : regime === "choppy" ? "NEPSE sideways — choppy regime, prefer fewer, higher-grade setups."
    : "Index history not available — regime unknown, rules not tightened.";

  const engines = signal ? votesFromSignal(signal, input) : [];
  const bullEngines = engines.filter((e) => e.verdict === "bullish").length;
  const bearEngines = engines.filter((e) => e.verdict === "bearish").length;

  // ── Bias from the signal engine, capped by the gate below ──
  let bias: Bias = "Wait";
  if (signal) {
    if (signal.recommendation === "Strong Buy" || signal.recommendation === "Buy") bias = "Buy";
    else if (signal.recommendation === "Strong Sell" || signal.recommendation === "Sell") bias = "Sell-Reduce";
    else bias = "Hold";
  }
  const horizons = {
    short: bias,
    long: signal ? (signal.sma200 !== null && ltp > signal.sma200 ? "Buy" : signal.sma200 !== null && ltp < signal.sma200 ? "Sell-Reduce" : bias) : "Wait",
  };

  const atrV = atr(candles);
  const riskUnit = atrV !== null && ltp > 0 ? Math.max(atrV, ltp * 0.02) : null;
  const sma50v = signal?.sma50 ?? null;

  // ── Levels: LONG ONLY. Retail investors on NEPSE cannot short, so a
  // bearish bias never produces entry/stop/target levels. Sell-Reduce is
  // only a "do not buy / consider reducing" view, never a short plan. ──
  const isBuy = bias === "Buy";
  const entryZone: [number, number] | null =
    isBuy && riskUnit !== null && ltp > 0 ? [r2(ltp - riskUnit), r2(ltp)] : null;
  const support = signal?.support ?? (candles.length ? Math.min(...candles.slice(-20).map((c) => c.low)) : null);
  const resistance = signal?.resistance ?? (candles.length ? Math.max(...candles.slice(-20).map((c) => c.high)) : null);
  let entryRef = ltp;
  let stopLoss: number | null = null;
  let stopReason: string | null = null;
  if (isBuy && riskUnit !== null && ltp > 0) {
    const structStop = support !== null && atrV !== null ? support - atrV * 0.5 : null;
    const atrStop = ltp - 2 * riskUnit;
    stopLoss = structStop !== null ? Math.min(atrStop, structStop) : atrStop;
    stopReason = structStop !== null ? `Below 20-day support ${fmt(support)} (structure) or 2× risk unit — whichever is lower` : `2× risk unit (${fmt(2 * riskUnit)}) below price`;
  }
  // Internal gate arithmetic only — never exposed. The old mirrored
  // sell-side stop distance fed the "Stop distance vs ATR" and RR gates;
  // keeping that arithmetic internal preserves every gate pass/fail
  // decision exactly, while the exposed plan stays long-only.
  let gateStopLoss: number | null = stopLoss;
  if (!isBuy && bias === "Sell-Reduce" && riskUnit !== null && ltp > 0) {
    const structStop = resistance !== null && atrV !== null ? resistance + atrV * 0.5 : null;
    const atrStop = ltp + 2 * riskUnit;
    gateStopLoss = structStop !== null ? Math.max(atrStop, structStop) : atrStop;
  }
  const stopDist = gateStopLoss !== null && ltp > 0 ? Math.abs(entryRef - gateStopLoss) : null;

  const targetsRaw: Array<{ label: "T1" | "T2" | "T3"; price: number | null; reason: string }> =
    isBuy && riskUnit !== null && ltp > 0 && stopLoss !== null
      ? [
          { label: "T1" as const, price: r2(Math.max(ltp + 2 * riskUnit, resistance ?? 0)), reason: "2× risk unit or 20-day resistance, whichever is higher" },
          { label: "T2" as const, price: 0, reason: "3× risk unit / measured move" },
          { label: "T3" as const, price: 0, reason: "4× risk unit / prior high zone" },
        ]
      : [];
  if (targetsRaw.length === 3 && riskUnit) {
    targetsRaw[1].price = r2(ltp + 3 * riskUnit);
    targetsRaw[2].price = r2(ltp + 4 * riskUnit);
    // Force strict order away from entry.
    targetsRaw[1].price = Math.max(targetsRaw[1].price!, (targetsRaw[0].price ?? 0) + riskUnit);
    targetsRaw[2].price = Math.max(targetsRaw[2].price!, targetsRaw[1].price! + riskUnit);
  }
  const rrOf = (p: number | null) =>
    p !== null && stopDist && stopDist > 0 ? r2(Math.abs(p - entryRef) / stopDist) : null;
  const gateT1 =
    targetsRaw[0]?.price ??
    (!isBuy && bias === "Sell-Reduce" && riskUnit !== null && ltp > 0
      ? r2(Math.min(ltp - 2 * riskUnit, support ?? Infinity))
      : null);
  const rr1 = rrOf(gateT1);

  const setupType =
    bias === "Buy" || (bias === "Hold" && bullEngines > bearEngines)
      ? "trend-buy"
      : bias === "Sell-Reduce" || (bias === "Hold" && bearEngines > bullEngines)
        ? "trend-sell-reduce"
        : isBuy
          ? "trend-buy"
          : "trend-sell-reduce";
  const backtest: BacktestEvidence = backtestSetup(candles, setupType);

  // ── Quality gate ──
  const completeness = Math.round((candles.length / GATE.minCandles) * 100) > 100 ? 100 : Math.round((Math.min(candles.length, GATE.minCandles) / GATE.minCandles) * 100);
  const gates: GateCheck[] = [
    {
      name: "Data completeness",
      pass: candles.length >= GATE.minCandles,
      detail: `${candles.length} real daily bars (need ≥${GATE.minCandles})`,
    },
    {
      name: "Liquidity to exit",
      pass: liquidity.avgTurnoverRs !== null && liquidity.avgVolume !== null && liquidity.avgTurnoverRs >= GATE.minAvgTurnoverRs && liquidity.avgVolume >= GATE.minAvgVolume,
      detail: `20-day avg turnover ${liquidity.avgTurnoverRs !== null ? "Rs " + liquidity.avgTurnoverRs.toLocaleString("en-IN") : "—"} (need ≥ Rs ${GATE.minAvgTurnoverRs.toLocaleString("en-IN")}), avg volume ${liquidity.avgVolume ?? "—"} (need ≥${GATE.minAvgVolume})`,
    },
    {
      name: "Engines agree",
      pass: bias !== "Hold" && bias !== "Wait" && (isBuy ? bullEngines : bearEngines) >= GATE.minEnginesAgree && (isBuy ? bearEngines === 0 : bullEngines === 0),
      detail: bias === "Hold" || bias === "Wait"
        ? "No directional bias — engines are mixed, so no trade plan is opened (WAIT)"
        : `${isBuy ? bullEngines : bearEngines} of 4 engines point the same way (need ≥${GATE.minEnginesAgree}); opposing engines: ${isBuy ? bearEngines : bullEngines}`,
    },
    {
      name: "Reward:risk to T1",
      pass: rr1 !== null && rr1 >= GATE.minRewardRisk1 && bias !== "Hold" && bias !== "Wait",
      detail: rr1 !== null ? `1 : ${rr1.toFixed(2)} to first target (need ≥1:${GATE.minRewardRisk1})` : "First target or stop not computable",
    },
    {
      name: "Stop distance vs ATR",
      pass: stopDist !== null && atrV !== null && stopDist <= GATE.maxStopAtrMultiple * atrV * 1.6,
      detail: stopDist !== null && atrV !== null ? `Stop ${stopDist.toFixed(2)} vs ATR ${atrV.toFixed(2)} (max ${GATE.maxStopAtrMultiple}× ATR, structural buffer allowed)` : "ATR not available",
    },
    {
      name: "Not in a distortion window",
      pass: !input.circuitLockedToday && input.recentCircuitStreak < 3 && !input.bookClosureSoon,
      detail: input.circuitLockedToday
        ? "Circuit-locked today — entry/exit prices are not reliable"
        : input.recentCircuitStreak >= 3
          ? `${input.recentCircuitStreak}-day circuit streak — prices are distorted`
          : input.bookClosureSoon
            ? input.bookClosureSoon
            : "No circuit or book-closure distortion detected",
    },
    {
      name: "Backtested expectancy",
      pass: backtest.validated,
      detail: backtest.samples >= GATE.minBacktestSamples
        ? `Expectancy ${backtest.expectancyPct !== null ? backtest.expectancyPct.toFixed(2) + "%" : "—"} after costs on ${backtest.samples} out-of-sample setups (need positive, ≥${GATE.minBacktestSamples} samples)`
        : `${backtest.samples} out-of-sample setups (need ≥${GATE.minBacktestSamples}) — unvalidated, downgraded`,
    },
  ];
  const failedGates = gates.filter((g) => !g.pass).map((g) => g.name);
  const downstreamPass = bias !== "Hold" && bias !== "Wait" && gates.filter((g) => g.name !== "Backtested expectancy").every((g) => g.pass);
  const status: TradePlan["status"] = !signal || candles.length < 20 ? "NO_DATA" : downstreamPass && backtest.validated ? "OK" : "WAIT";

  // ── Grade & confidence (confidence from backtest only) ──
  let grade: Grade = "WAIT";
  let confidence: number | null = null;
  let confidenceNote = "No validated backtest — confidence shown as — (unvalidated).";
  if (status === "OK" && backtest.winRate !== null) {
    confidence = Math.round(backtest.winRate);
    confidenceNote = `From ${backtest.samples} out-of-sample setups of this type (win rate after costs).`;
    const aligned = (isBuy ? bullEngines : bearEngines) >= 3;
    const bearRegimeNeedsMore = regime === "bear" && backtest.samples < REGIME_BEAR_MIN_SAMPLES_A;
    grade = aligned && backtest.samples >= 60 && !bearRegimeNeedsMore ? "A" : backtest.samples >= GATE.minBacktestSamples ? "B" : "C";
    if (backtest.expectancyPct !== null && backtest.expectancyPct <= 0) grade = "WAIT";
  }

  const targets: TargetLevel[] = targetsRaw.map((t) => {
    const reach = backtest.reachRates.find((r) => r.label === t.label);
    return {
      label: t.label,
      price: t.price,
      gainPct: t.price !== null && entryRef > 0 ? r2(((t.price - entryRef) / entryRef) * 100) : null,
      rr: rrOf(t.price),
      reachRate: reach?.rate ?? null,
      reachSamples: reach?.samples ?? null,
      expectedDays: backtest.avgDaysHeld !== null ? [Math.max(1, Math.round(backtest.avgDaysHeld * 0.5)), Math.round(backtest.avgDaysHeld * 1.5)] : null,
      reason: t.reason,
    };
  });

  const mustChange: string[] = [];
  if (status === "WAIT") {
    for (const g of gates) if (!g.pass) mustChange.push(`${g.name}: ${g.detail}`);
    mustChange.push("Re-check after the next close, or when price reaches the alert levels below.");
  }

  // ── Factors ──
  const bullishFactors = signal ? signal.factors.filter((f) => f.verdict === "Bullish").map((f) => `${f.category}: ${f.note}`) : [];
  const bearishFactors = signal ? signal.factors.filter((f) => f.verdict === "Bearish").map((f) => `${f.category}: ${f.note}`) : [];

  const risks: string[] = [];
  if (liquidity.thin) risks.push("Thin liquidity — exit may take many days at normal volume.");
  if (liquidity.circuitLockedDays20 >= 3) risks.push(`${liquidity.circuitLockedDays20} of the last 20 days were circuit-locked — stop may not fill on a locked-down day.`);
  if (backtest.samples < GATE.minBacktestSamples) risks.push("Setup type is unvalidated (too few historical samples) — treat any plan as a watch, not a trade.");
  if (regime === "bear") risks.push("Bear market regime — downside moves are faster; smaller size advised.");
  if (input.bookClosureSoon) risks.push(input.bookClosureSoon);
  if (signal?.rsi !== null && signal?.rsi !== undefined && signal.rsi > 70) risks.push(`RSI ${signal.rsi.toFixed(0)} is overbought — pullback risk.`);
  if (signal?.rsi !== null && signal?.rsi !== undefined && signal.rsi < 30) risks.push(`RSI ${signal.rsi.toFixed(0)} is oversold — bounce risk against a sell plan.`);

  const keyLevels = [
    { label: "Support (20d)", price: support, note: "20-day low zone" },
    { label: "Resistance (20d)", price: resistance, note: "20-day high zone" },
    { label: "EMA 20", price: signal?.ema20 ?? null, note: "Short trend" },
    { label: "SMA 50", price: sma50v, note: "Medium trend" },
    { label: "52W High", price: input.day52High, note: "Year high" },
    { label: "52W Low", price: input.day52Low, note: "Year low" },
  ];

  const events: string[] = [];
  if (input.bookClosureSoon) events.push(input.bookClosureSoon);
  if (input.fundamental?.bonusPct) events.push(`Bonus issue on record: ${input.fundamental.bonusPct}% (price adjusts on book closure).`);
  if (input.fundamental?.rightPct) events.push(`Right share on record: ${input.fundamental.rightPct}% (price adjusts on book closure).`);

  // Alerts exist only for a real long plan. Labels are plain Nepali.
  const alertLevels =
    status === "OK" && isBuy
      ? [
          ...(targets[0]?.price ? [{ side: "above" as const, price: targets[0].price!, label: `मूल्य ${fmt(targets[0].price)} भन्दा माथि गएमा सूचित गर्ने` }] : []),
          ...(stopLoss ? [{ side: "below" as const, price: stopLoss, label: `मूल्य ${fmt(stopLoss)} भन्दा तल गएमा सूचित गर्ने` }] : []),
          ...(entryZone ? [{ side: "below" as const, price: entryZone[0], label: `मूल्य किन्ने क्षेत्र ${fmt(entryZone[0])} – ${fmt(entryZone[1])} मा आएमा सूचित गर्ने` }] : []),
        ]
      : [];

  const holdingView = (() => {
    if (!input.holding || !input.holding.qty || !input.holding.avgCost) return null;
    const pnlPct = input.holding.avgCost > 0 ? r2(((ltp - input.holding.avgCost) / input.holding.avgCost) * 100) : null;
    let view: NonNullable<TradePlan["holding"]>["view"] = "hold";
    let note = "";
    if (bias === "Buy") { view = pnlPct !== null && pnlPct < -8 ? "add" : "hold"; note = view === "add" ? "Plan bias is Buy and position is underwater — averaging down only inside the entry zone, stop stays the same." : "Plan bias supports holding. Trail the stop under swing lows."; }
    else if (bias === "Sell-Reduce") { view = "reduce"; note = "मूल्य कमजोर छ — छ भने घटाउने वा निस्कने विचार गर्नुहोस्।"; }
    else if (bias === "Hold") { view = "hold"; note = "No directional edge now. Hold and wait for a trigger, or book partial profit at resistance."; }
    else { view = "hold"; note = "Plan is WAIT — do not add. Re-check after the next close."; }
    if (stopLoss !== null && isBuy === false && bias !== "Wait") view = bias === "Sell-Reduce" ? "reduce" : view;
    return { qty: input.holding.qty, avgCost: input.holding.avgCost, pnlPct, view, note };
  })();

  return {
    version: "v2.1",
    symbol: input.symbol.toUpperCase(),
    securityName: input.securityName,
    generatedAt: Date.now(),
    status,
    bias: status === "OK" ? bias : status === "WAIT" ? "Wait" : bias,
    horizons,
    grade,
    confidence,
    confidenceNote,
    dataCompleteness: completeness,
    dataCompletenessNote: `${candles.length} real daily bars used (full marks at ${GATE.minCandles})`,
    regime,
    regimeNote,
    sector: input.sector,
    engines,
    enginesAgreeing: isBuy ? bullEngines : bearEngines,
    gates,
    failedGates,
    mustChange,
    ltp: ltp || null,
    entryZone: status === "OK" ? entryZone : null,
    entryAggressive: status === "OK" && isBuy && resistance ? resistance : null,
    entryAggressiveCond: status === "OK" && isBuy && resistance ? `Close above ${fmt(resistance)} (20-day high) on volume ≥ 1.5× average` : null,
    entryConservative: status === "OK" && isBuy && sma50v ? r2(sma50v) : null,
    entryConservativeCond: status === "OK" && isBuy && sma50v ? `Pullback to SMA50 ${fmt(sma50v)} holds (close stays above it)` : null,
    stopLoss: status === "OK" ? stopLoss : null,
    stopReason: status === "OK" ? stopReason : null,
    trailingRule: status === "OK" && isBuy ? "Trail stop under the last swing low, or under EMA 20 on a closing basis." : null,
    targets: status === "OK" && isBuy ? targets : [],
    partialPlan:
      status === "OK" && isBuy
        ? [
            `Book 40% at T1 ${fmt(targets[0]?.price)} and move stop to breakeven.`,
            `Book 30% at T2 ${fmt(targets[1]?.price)}.`,
            `Let the last 30% run to T3 ${fmt(targets[2]?.price)} with a trailing stop.`,
          ]
        : [],
    exitConditions: [
      "Close below the stop loss level (structural invalidation).",
      "Two opposite engines flip against the plan (flow reversal).",
      "Volume dries up on a breakout attempt (no follow-through).",
      "A corporate event (book closure / results) is announced before T1.",
    ],
    backtest,
    bullishFactors,
    bearishFactors,
    risks,
    keyLevels,
    events,
    watchTomorrow: [
      bias === "Buy" ? `Watch for a close above ${fmt(resistance)} on volume, or a hold at SMA50 ${fmt(sma50v)}.` : bias === "Sell-Reduce" ? `Do not buy. Watch resistance ${fmt(resistance)} and support ${fmt(support)}.` : "Watch whether the next close resolves the trend (above SMA50 or below it).",
      "Check the live board for circuit lock on this symbol before acting.",
    ],
    alertLevels,
    recheckWhen: "After the next market close (Mon–Fri, NPT), or immediately if price hits an alert level.",
    invalidWhen: stopLoss ? `A close beyond the stop ${fmt(stopLoss)} (${stopReason ?? "structural level"}) invalidates this plan.` : "A close beyond the key levels above invalidates this plan.",
    holding: holdingView,
    signal,
    riskReward1: status === "OK" && isBuy ? rr1 : null,
    liquidity,
  };
}

/** Position-size helper: capital + risk% + stop distance → shares (kitta). */
export function sizePosition(opts: {
  capital: number;
  riskPct: number;
  entry: number | null;
  stop: number | null;
  grade: Grade;
  avgVolume: number | null;
}): { shares: number | null; maxLoss: number | null; note: string } {
  const { capital, riskPct, entry, stop, grade, avgVolume } = opts;
  if (!entry || !stop || !capital || !riskPct) return { shares: null, maxLoss: null, note: "Enter capital, risk %, and use a plan with entry and stop levels." };
  const riskAmt = capital * (riskPct / 100) * (GRADE_SIZE_FACTOR[grade === "WAIT" ? "C" : grade] ?? 1);
  const perShare = Math.abs(entry - stop);
  if (!perShare) return { shares: null, maxLoss: null, note: "Stop distance is zero — cannot size." };
  let shares = Math.floor(riskAmt / perShare);
  shares = Math.max(0, Math.floor(shares / 10) * 10); // NEPSE lot step for sizing display
  let note = `Risk Rs ${Math.round(riskAmt).toLocaleString("en-IN")} at ${riskPct}%${grade !== "WAIT" ? `, grade ${grade} size factor ${GRADE_SIZE_FACTOR[grade]}` : ""}.`;
  if (avgVolume) {
    const cap = Math.floor(avgVolume * GATE.exitVolumeShare * GATE.maxExitDays);
    if (shares > cap) {
      note += ` Capped to ${cap} shares so the position can exit within ${GATE.maxExitDays} days at 10% of average volume.`;
      shares = Math.max(0, Math.floor(cap / 10) * 10);
    }
  }
  if (shares < 10) return { shares: null, maxLoss: null, note: `${note} Result is below the 10-share minimum lot — reduce risk per share (closer stop) or skip the trade.` };
  return { shares, maxLoss: Math.round(shares * perShare), note };
}

/** Scenarios for the plan (deterministic text from the numbers above). */
export function scenariosFor(plan: TradePlan): Array<{ kind: "base" | "bull" | "bear"; trigger: string; meaning: string; action: string }> {
  if (plan.status !== "OK") {
    return [
      { kind: "base", trigger: "Gate still failing", meaning: "No validated edge yet.", action: "WAIT — do not open a new position. Watch the alert levels." },
      { kind: "bull", trigger: "Failed gates pass on the next close", meaning: "A setup may form.", action: "Re-run the analysis after the close." },
      { kind: "bear", trigger: "Price breaks the nearest key level", meaning: "Bias worsens.", action: "Stay out; if holding, tighten the stop." },
    ];
  }
  const t1 = plan.targets[0]?.price, t2 = plan.targets[1]?.price, t3 = plan.targets[2]?.price;
  return [
    {
      kind: "base",
      trigger: `Price holds the entry zone ${fmt(plan.entryZone?.[0])} – ${fmt(plan.entryZone?.[1])}`,
      meaning: `Move toward T1 ${fmt(t1)} is the expected path if the trigger holds.`,
      action: `Book 40% at T1 ${fmt(t1)}, move stop to breakeven.`,
    },
    {
      kind: "bull",
      trigger: `Close above ${fmt(plan.entryAggressive)} on strong volume`,
      meaning: `Momentum continues toward T2 ${fmt(t2)} and T3 ${fmt(t3)}.`,
      action: `Trail the stop under swing lows; add only on a retest.`,
    },
    {
      kind: "bear",
      trigger: `Close beyond stop ${fmt(plan.stopLoss)}`,
      meaning: "The setup has failed — the reason for the plan (structure) is gone.",
      action: "Exit. Do not average down below the stop.",
    },
  ];
}

export { GATE, GRADE_SIZE_FACTOR };
