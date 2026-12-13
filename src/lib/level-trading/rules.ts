// ─── The Level Trading rulebook, R1–R8 ──────────────────────────────────────
// Pure functions. Given real bars up to the scan date they decide pass/fail
// for every rule, produce the zones and write one evidence row per rule.
// Nothing in this file reads the wall clock or the future.

import { STRATEGY_CONFIG, type StrategyConfig } from "./config";
import { atr, dmaTmaState, ema, isRising, median, obvConfirmation, obvSlope, returnPct, sma, supertrendState } from "./indicators";
import type { Bar, ConfirmEvidence, EvidenceSnapshot, LevelPick, Zone } from "./types";

export type RuleRow = EvidenceSnapshot["rules"][number];

export type Regime = {
  name: "bull" | "bear" | "choppy" | "unknown";
  pass: boolean;
  close: number | null;
  sma50: number | null;
  sma200: number | null;
  sma200Rising: boolean | null;
  note_ne: string;
};

/** R1 — index above SMA50 and SMA200, with the SMA200 still rising. */
export function regimeOf(indexBars: Bar[], cfg: StrategyConfig = STRATEGY_CONFIG): Regime {
  const bars = indexBars.filter((b) => b.close > 0);
  const closes = bars.map((b) => b.close);
  if (closes.length < cfg.regime.smaSlow + cfg.regime.slopeLookback) {
    return {
      name: "unknown",
      pass: false,
      close: closes.at(-1) ?? null,
      sma50: sma(closes, cfg.regime.smaFast),
      sma200: sma(closes, cfg.regime.smaSlow),
      sma200Rising: null,
      note_ne: "सूचकाङ्कको पर्याप्त इतिहास छैन — बजारको अवस्था जाँच्न सकिएन।",
    };
  }
  const close = closes[closes.length - 1];
  const s50 = sma(closes, cfg.regime.smaFast)!;
  const s200 = sma(closes, cfg.regime.smaSlow)!;
  const rising = isRising(closes, cfg.regime.smaSlow, cfg.regime.slopeLookback) ?? false;
  const pass = close > s50 && close > s200 && rising;
  const name: Regime["name"] = pass ? "bull" : close < s200 && s50 < s200 ? "bear" : "choppy";
  const note_ne = pass
    ? "नेप्से सूचकाङ्क ५० र २०० दिनको औसतभन्दा माथि छ र २०० दिनको औसत माथि उठिरहेको छ।"
    : close < s200
      ? "नेप्से सूचकाङ्क २०० दिनको औसतभन्दा तल छ — नयाँ खरिदको वातावरण अनुकूल छैन।"
      : rising
        ? "सूचकाङ्क २०० दिनको औसतभन्दा माथि छ तर ५० दिनको औसतभन्दा तल — दिशा स्पष्ट छैन।"
        : "सूचकाङ्क २०० दिनको औसत माथि उठिरहेको छैन — वातावरण अनुकूल छैन।";
  return { name, pass, close, sma50: s50, sma200: s200, sma200Rising: rising, note_ne };
}

export type Trigger = {
  kind: "pullback" | "breakout";
  /** High of the base the close broke, or the pullback reversal high. */
  triggerLevel: number;
  volumeFactor: number;
  contraction: number | null;
  note_ne: string;
};

/** R4 — one of: pullback reversal after a quiet dip, or a contraction breakout. */
export function detectTrigger(bars: Bar[], cfg: StrategyConfig = STRATEGY_CONFIG): Trigger | null {
  const n = bars.length;
  if (n < 60) return null;
  const last = bars[n - 1];
  const prev = bars[n - 2];
  const closes = bars.map((b) => b.close);
  const a = atr(bars, 14);
  if (a === null || a <= 0) return null;
  const e20 = ema(closes, 20);
  if (e20 === null) return null;
  const avgVol = bars.slice(-21, -1).reduce((s, b) => s + b.volume, 0) / 20;
  if (!(avgVol > 0)) return null;
  const volFactor = last.volume / avgVol;

  // (a) Pullback to the 20 EMA zone on declining volume, then a reversal close
  // with rising volume. The dip must be quiet, not a heavy sell-off.
  const look = bars.slice(-cfg.entry.pullbackLookbackDays - 1, -1);
  const dipped = look.some((b) => b.low <= e20 + 0.35 * a);
  const dipVolQuiet = look.filter((b) => b.volume < avgVol).length >= Math.ceil(look.length * 0.5);
  const reversal = last.close > prev.high && last.close > last.open;
  if (dipped && dipVolQuiet && reversal && volFactor >= cfg.entry.pullbackVolumeFactor) {
    return {
      kind: "pullback",
      triggerLevel: prev.high,
      volumeFactor: volFactor,
      contraction: null,
      note_ne: `मूल्य २० दिनको औसत (${e20.toFixed(2)}) नजिक झरेर कम कारोबारमा फर्कियो; अघिल्लो दिनको उच्च ${prev.high.toFixed(2)} माथि बन्द भयो, कारोबार औसतको ${volFactor.toFixed(2)} गुण।`,
    };
  }

  // (b) Breakout after volatility contraction: close above the base high on
  // volume ≥ 1.5× the 20-day average.
  const base = bars.slice(-cfg.entry.breakoutLookbackDays - 1, -1);
  const baseHigh = Math.max(...base.map((b) => b.high));
  const win = cfg.entry.contractionWindowDays;
  const rng = (arr: Bar[]) => Math.max(...arr.map((b) => b.high)) - Math.min(...arr.map((b) => b.low));
  const shortRng = rng(bars.slice(-win));
  const longRng = rng(bars.slice(-60));
  const contraction = longRng > 0 ? shortRng / longRng : null;
  if (
    last.close > baseHigh &&
    volFactor >= cfg.entry.breakoutVolumeFactor &&
    contraction !== null &&
    contraction <= cfg.entry.contractionRatio
  ) {
    return {
      kind: "breakout",
      triggerLevel: baseHigh,
      volumeFactor: volFactor,
      contraction,
      note_ne: `${cfg.entry.breakoutLookbackDays} दिनको उच्च ${baseHigh.toFixed(2)} माथि बन्द भयो; हल्ला साँघुरिएको थियो (छोटो दायरा लामो दायराको ${(contraction * 100).toFixed(0)}%), कारोबार औसतको ${volFactor.toFixed(2)} गुण।`,
    };
  }
  return null;
}

export type Levels = {
  entryRef: number;
  buyZone: Zone;
  doNotChase: number;
  stopZone: Zone;
  riskPerShare: number;
  targets: { T1: number; T2: number };
  rewardRiskT1: number | null;
  atr: number | null;
  nearestResistance: number | null;
};

/** R6 — zones: buy zone, no-chase line, stop zone, T1/T2 from real levels. */
export function computeLevels(bars: Bar[], trigger: Trigger, cfg: StrategyConfig = STRATEGY_CONFIG): Levels {
  const n = bars.length;
  const last = bars[n - 1];
  const a = atr(bars, 14) ?? Math.max(1, last.close * 0.02);
  const closes = bars.map((b) => b.close);
  const e20 = ema(closes, 20) ?? last.close;
  const s50 = sma(closes, cfg.leader.smaFast) ?? last.close;

  const anchor = trigger.kind === "pullback" ? Math.min(last.close, Math.max(e20, s50)) : last.close;
  const zoneLow = Math.max(0.01, Math.min(anchor, last.close) - cfg.entry.zoneWidthAtr * a);
  const buyZone: Zone = { low: round2(zoneLow), high: round2(Math.max(anchor, last.close)) };
  const entryRef = buyZone.high;
  const doNotChase = round2(entryRef + cfg.entry.noChaseAtr * a);

  const swingLow = Math.min(...bars.slice(-cfg.risk.swingLookbackDays).map((b) => b.low));
  const structural = swingLow - cfg.risk.gapBufferAtr * a;
  const atrStop = entryRef - cfg.risk.stopAtrMultiple * a;
  // The more conservative stop for a long is the lower one.
  const stopHigh = round2(Math.min(structural, atrStop));
  const stopZone: Zone = { low: round2(stopHigh - 0.35 * a), high: stopHigh };
  const riskPerShare = Math.max(0.01, entryRef - stopHigh);

  // T1 must be a REAL level above the entry: nearest resistance or 1.5R,
  // whichever is nearer. This is what makes the RR gate honest.
  const priorHighs = bars.slice(-60, -1).map((b) => b.high).filter((h) => h > entryRef);
  const nearestResistance = priorHighs.length ? Math.min(...priorHighs) : null;
  const r1 = entryRef + cfg.exits.t1R * riskPerShare;
  const t1 = nearestResistance !== null ? Math.min(r1, Math.max(nearestResistance, entryRef + 0.5 * riskPerShare)) : r1;
  const r2 = entryRef + cfg.exits.t2R * riskPerShare;
  const t2 = Math.max(r2, t1 + 0.25 * riskPerShare);

  return {
    entryRef: round2(entryRef),
    buyZone,
    doNotChase,
    stopZone,
    riskPerShare: round2(riskPerShare),
    targets: { T1: round2(t1), T2: round2(t2) },
    rewardRiskT1: riskPerShare > 0 ? round2((t1 - entryRef) / riskPerShare) : null,
    atr: round2(a),
    nearestResistance: nearestResistance !== null ? round2(nearestResistance) : null,
  };
}

export type Group = {
  key: "technical" | "flow" | "market_sector" | "fundamental" | "news_events";
  label_ne: string;
  /** True only when this group's own data exists. Missing data is NOT negative. */
  available: boolean;
  positive: boolean;
  detail: string;
  detail_ne: string;
};

export type CoreResult = {
  trigger: Trigger | null;
  levels: Levels | null;
  groups: Group[];
  positiveGroups: number;
  rules: RuleRow[];
  /** Prompt 1.10 §A stage evidence (computed from the same bars, no future). */
  confirmStage: ConfirmEvidence;
  leader: {
    sma50: number | null;
    sma200: number | null;
    sma200Rising: boolean | null;
    retShort: number | null;
    retLong: number | null;
    distFromHighPct: number | null;
    sectorShortMedian: number | null;
    sectorLongMedian: number | null;
  };
  liquidity: { avgTurnoverRs: number | null; avgVolume: number | null; exitDays: number | null; limitLocks60: number };
};

export type EvalInput = {
  bars: Bar[];
  indexBars: Bar[];
  sectorReturns: { short: number[]; long: number[] };
  indexReturn: { short: number | null; long: number | null };
  fundamentals:
    | {
        eps: number | null;
        pe: number | null;
        roe: number | null;
        sectorPe?: number | null;
        pbv?: number | null;
        /** Set by fundamentals.ts: does this stock have its own EPS/PE? */
        available?: boolean;
        positive?: boolean;
        detail?: string;
        detail_ne?: string;
      }
    | null;
  events: {
    bookClosureDate: string | null;
    seriousNegativeNews: string | null;
    /** True only when a real news/events feed is wired. */
    newsAvailable?: boolean;
  };
  asOf: string;
  cfg?: StrategyConfig;
};

/**
 * Evaluate R1–R8 on data that ends at `asOf`. Any bar after `asOf` throws:
 * that is the anti-look-ahead guard, enforced in code rather than by habit.
 */
export function evaluateCore(input: EvalInput): CoreResult {
  const cfg = input.cfg ?? STRATEGY_CONFIG;
  const future = input.bars.find((b) => b.date > input.asOf);
  if (future) throw new Error(`look-ahead blocked: ${future.date} > ${input.asOf}`);
  const indexFuture = input.indexBars.find((b) => b.date > input.asOf);
  if (indexFuture) throw new Error(`look-ahead blocked (index): ${indexFuture.date} > ${input.asOf}`);

  const bars = input.bars;
  const last = bars[bars.length - 1];
  const closes = bars.map((b) => b.close);
  const rules: RuleRow[] = [];

  // ── R1 regime gate ──
  const regime = regimeOf(input.indexBars, cfg);
  rules.push({
    rule: "R1",
    name: "बजारको अवस्था (सूचकाङ्क)",
    pass: regime.pass,
    value: regime.close !== null ? `सूचकाङ्क ${regime.close.toFixed(2)}` : "—",
    threshold: `SMA50 ${regime.sma50?.toFixed(2) ?? "—"} · SMA200 ${regime.sma200?.toFixed(2) ?? "—"} · २०० दिनको औसत माथि उठेको: ${regime.sma200Rising === null ? "—" : regime.sma200Rising ? "हो" : "होइन"}`,
  });

  // ── R3 leader selection ──
  const s50 = sma(closes, cfg.leader.smaFast);
  const s200 = sma(closes, cfg.leader.smaSlow);
  const rising = isRising(closes, cfg.leader.smaSlow, cfg.leader.slopeLookback);
  const retShort = returnPct(closes, cfg.leader.returnShortDays);
  const retLong = returnPct(closes, cfg.leader.returnLongDays);
  const high52 = Math.max(...bars.slice(-250).map((b) => b.high));
  const distFromHighPct = high52 > 0 ? ((high52 - last.close) / high52) * 100 : null;
  const sectorShortMedian = median(input.sectorReturns.short);
  const sectorLongMedian = median(input.sectorReturns.long);
  const leaderPass =
    s50 !== null &&
    s200 !== null &&
    last.close > s50 &&
    last.close > s200 &&
    rising === true &&
    retShort !== null &&
    input.indexReturn.short !== null &&
    retShort > input.indexReturn.short &&
    sectorShortMedian !== null &&
    retShort >= sectorShortMedian &&
    retLong !== null &&
    input.indexReturn.long !== null &&
    retLong > input.indexReturn.long &&
    (sectorLongMedian === null || retLong >= sectorLongMedian) &&
    distFromHighPct !== null &&
    distFromHighPct <= cfg.leader.maxDistanceFrom52wHighPct;
  rules.push({
    rule: "R3",
    name: "अगुवा छनोट",
    pass: leaderPass,
    value: `मूल्य ${last.close.toFixed(2)} · ३ महिना ${retShort?.toFixed(1) ?? "—"}% · ६ महिना ${retLong?.toFixed(1) ?? "—"}% · ५२ हप्ताको उच्चबाट ${distFromHighPct?.toFixed(1) ?? "—"}%`,
    threshold: `SMA50 ${s50?.toFixed(2) ?? "—"} माथि · SMA200 ${s200?.toFixed(2) ?? "—"} माथि · सूचकाङ्कभन्दा माथि (३/६ महिना) · क्षेत्रको मध्यभन्दा माथि · ५२ हप्ताको उच्चबाट ≤${cfg.leader.maxDistanceFrom52wHighPct}%`,
  });

  // ── R4 entry trigger ──
  const trigger = detectTrigger(bars, cfg);
  rules.push({
    rule: "R4",
    name: "प्रवेश संकेत",
    pass: trigger !== null,
    value: trigger ? trigger.note_ne : "न झरेर फर्कने, न साँघुरिएर ब्रेकआउट भएको अवस्था भेटिएन",
    threshold: `झरेर फर्कने: कारोबार ≥${cfg.entry.pullbackVolumeFactor}× औसत · ब्रेकआउट: कारोबार ≥${cfg.entry.breakoutVolumeFactor}× औसत र दायरा साँघुरो`,
  });

  // ── R6 zones ──
  const levels = trigger ? computeLevels(bars, trigger, cfg) : null;
  rules.push({
    rule: "R6",
    name: "जोखिम र क्षेत्र",
    pass: levels !== null && levels.rewardRiskT1 !== null && levels.rewardRiskT1 >= cfg.risk.minRewardRiskT1,
    value: levels
      ? `किन्ने क्षेत्र ${levels.buyZone.low.toFixed(2)}–${levels.buyZone.high.toFixed(2)} · स्टप ${levels.stopZone.high.toFixed(2)} · जोखिम:नाफा १:${levels.rewardRiskT1?.toFixed(2) ?? "—"}`
      : "किन्ने क्षेत्र गणना गर्न सकिएन",
    threshold: `जोखिम:नाफा T1 मा ≥१:${cfg.risk.minRewardRiskT1} · जोखिम प्रति कारोबार ${cfg.risk.riskPerTradePct}% · स्टप ${cfg.risk.stopAtrMultiple}× ATR भन्दा टाढा होइन`,
  });

  // ── R2 universe (liquidity slice; the data gate runs in the scanner) ──
  const last20 = bars.slice(-20);
  const turnovers = last20.map((b) => b.close * b.volume).filter((v) => v > 0);
  const avgTurnover = turnovers.length ? turnovers.reduce((s, v) => s + v, 0) / turnovers.length : null;
  const avgVolume = last20.length ? last20.reduce((s, b) => s + b.volume, 0) / last20.length : null;
  let limitLocks60 = 0;
  for (let i = Math.max(1, bars.length - 60); i < bars.length; i++) {
    const pc = bars[i - 1].close;
    if (pc > 0 && Math.abs(bars[i].close / pc - 1) * 100 >= 15 - 0.15) limitLocks60++;
  }
  // Exit days for a reference position (Rs 200k) at 10% of average volume.
  const refShares = last.close > 0 ? cfg.universe.defaultPositionRs / last.close : 0;
  const exitDays =
    avgVolume && avgVolume > 0 ? Math.ceil(refShares / (avgVolume * cfg.universe.exitVolumeShare)) : null;
  const liquidPass =
    avgTurnover !== null &&
    avgVolume !== null &&
    avgTurnover >= cfg.universe.minAvgTurnoverRs &&
    avgVolume >= cfg.universe.minAvgVolume &&
    limitLocks60 <= cfg.universe.maxLimitLockDays &&
    (exitDays === null || exitDays <= cfg.universe.maxExitDays);
  rules.push({
    rule: "R2",
    name: "कारोबार योग्यता",
    pass: liquidPass,
    value: `दैनिक कारोबार ${avgTurnover !== null ? "रु " + Math.round(avgTurnover).toLocaleString("en-IN") : "—"} · औसत सेयर ${avgVolume !== null ? Math.round(avgVolume).toLocaleString("en-IN") : "—"} · ६० दिनमा सीमा-लक ${limitLocks60} दिन`,
    threshold: `कारोबार ≥रु ${cfg.universe.minAvgTurnoverRs.toLocaleString("en-IN")} · सेयर ≥${cfg.universe.minAvgVolume} · सीमा-लक ≤${cfg.universe.maxLimitLockDays}`,
  });

  // ── R5 five independent confirmation groups ──
  const macdOk = ema(closes, 12) !== null && ema(closes, 26) !== null && (ema(closes, 12)! > ema(closes, 26)!);
  const technical = last.close > (s50 ?? Infinity) && last.close > (s200 ?? Infinity) && rising === true && macdOk;
  const vol20 = bars.slice(-21, -1).reduce((s, b) => s + b.volume, 0) / 20;
  const obv = obvSlope(bars.map((b) => ({ ...b })), 20);
  const flow = vol20 > 0 && last.volume >= cfg.confirm.volumeFactor * vol20 && obv !== null && obv > 0;
  const marketSector =
    regime.pass &&
    retShort !== null &&
    input.indexReturn.short !== null &&
    retShort > input.indexReturn.short &&
    (sectorShortMedian === null || retShort >= sectorShortMedian);
  const f = input.fundamentals;
  // A group with no data of its own is UNAVAILABLE, not negative.
  const fundamentalAvailable = !!(f && (f.available ?? (f.eps !== null && f.pe !== null)));
  const fundamental = fundamentalAvailable ? (f!.positive ?? false) : false;
  const closureSoon = bookClosureInsideWindow(input.events.bookClosureDate, input.asOf, cfg.confirm.eventLookaheadDays);
  const newsAvailable = input.events.newsAvailable === true;
  const newsEvents = newsAvailable ? !input.events.seriousNegativeNews && !closureSoon : false;
  const groups: Group[] = [
    { key: "technical", label_ne: "प्राविधिक अवस्था", available: true, positive: technical, detail: `close > SMA50 & SMA200, SMA200 rising, EMA12 > EMA26`, detail_ne: technical ? "मूल्य दुवै औसतभन्दा माथि, २०० दिनको औसत उठिरहेको र छोटो औसत पनि माथि।" : "प्राविधिक अवस्था पूरा भएन।" },
    { key: "flow", label_ne: "कारोबार दबाब", available: true, positive: flow, detail: `volume ${vol20 > 0 ? (last.volume / vol20).toFixed(2) : "—"}× avg20, OBV slope ${obv ?? "—"}`, detail_ne: flow ? "आजको कारोबार औसतभन्दा बढी छ र जम्मा हुने दबाब देखिन्छ।" : "कारोबार दबाबले पुष्टि गरेन।" },
    { key: "market_sector", label_ne: "बजार र क्षेत्र", available: sectorShortMedian !== null && input.indexReturn.short !== null, positive: marketSector, detail: `index gate ${regime.name}, stock 3m ${retShort ?? "—"}% vs index ${input.indexReturn.short ?? "—"}%, sector median ${sectorShortMedian ?? "—"}%`, detail_ne: marketSector ? "बजार र क्षेत्र दुवैले साथ दिएका छन्।" : "बजार वा क्षेत्रको साथ पुगेन।" },
    { key: "fundamental", label_ne: "मौलिक गुण", available: fundamentalAvailable, positive: fundamental, detail: fundamentalAvailable ? (f?.detail ?? `EPS ${f?.eps ?? "—"}, P/E ${f?.pe?.toFixed(1) ?? "—"} vs sector ${f?.sectorPe?.toFixed(1) ?? "—"}`) : "मौलिक तथ्य उपलब्ध छैन — यो समूह अनुपलब्ध", detail_ne: fundamentalAvailable ? (f?.detail_ne ?? (fundamental ? "आम्दानी र मूल्य अनुपात क्षेत्रको तुलनामा ठीक छ।" : "मौलिक गुण क्षेत्रको तुलनामा कमजोर छ।")) : "कम्पनीको आम्दानी वा मूल्य अनुपात उपलब्ध छैन — अनुपलब्ध मानियो।" },
    { key: "news_events", label_ne: "समाचार र घटना", available: newsAvailable, positive: newsEvents, detail: newsAvailable ? (input.events.seriousNegativeNews ?? (closureSoon ? `book closure ${input.events.bookClosureDate}` : "no hard negative found")) : "समाचार स्रोत जोडिएको छैन — यो समूह अनुपलब्ध", detail_ne: newsAvailable ? (newsEvents ? "गम्भीर नकारात्मक समाचार वा बुक क्लोजर भेटिएन।" : "गम्भीर नकारात्मक समाचार वा बुक क्लोजर छ।") : "समाचार स्रोत जोडिएको छैन — अनुपलब्ध मानियो।" },
  ];
  const availableGroups = groups.filter((g) => g.available).length;
  const positiveGroups = groups.filter((g) => g.positive).length;
  // "At least 4 of the AVAILABLE groups positive, with at least 4 groups available."
  rules.push({
    rule: "R5",
    name: "पुष्टि (उपलब्ध समूह)",
    pass: availableGroups >= cfg.confirm.minGroupsPositive && positiveGroups >= cfg.confirm.minGroupsPositive,
    value: `${availableGroups}/५ समूह उपलब्ध, ${positiveGroups} सकारात्मक (${groups.filter((g) => g.positive).map((g) => g.label_ne).join(", ") || "कुनै छैन"})`,
    threshold: `कम्तीमा ${cfg.confirm.minGroupsPositive} समूह उपलब्ध र तीमध्ये ${cfg.confirm.minGroupsPositive} सकारात्मक`,
  });

  // ── Prompt 1.10 §A: Stage 2 confirmation (additive; R5 above unchanged) ──
  const confirmStage = evaluateConfirmStage(bars, trigger !== null, cfg);

  return {
    trigger,
    levels,
    groups,
    positiveGroups,
    rules,
    confirmStage,
    leader: {
      sma50: s50,
      sma200: s200,
      sma200Rising: rising,
      retShort,
      retLong,
      distFromHighPct,
      sectorShortMedian,
      sectorLongMedian,
    },
    liquidity: { avgTurnoverRs: avgTurnover, avgVolume, exitDays, limitLocks60 },
  };
}

/** R8 — the full abstain decision, with the first failing rule as the reason. */
export function abstainReason(core: CoreResult, regime: Regime, cfg: StrategyConfig = STRATEGY_CONFIG): { rule: RuleRow["rule"]; reason_ne: string } | null {
  if (!regime.pass) return { rule: "R1", reason_ne: "आज कुनै राम्रो सेटअप छैन — बजारको अवस्था अनुकूल छैन।" };
  const order: RuleRow["rule"][] = ["R2", "R3", "R4", "R6", "R5"];
  for (const id of order) {
    const row = core.rules.find((r) => r.rule === id);
    if (row && !row.pass) {
      const ne: Record<string, string> = {
        R2: "कारोबार योग्यता पुगेन (पातलो कारोबार वा धेरै सीमा-लक)।",
        R3: "यो शेयर अगुवा मानिने सर्त पूरा गर्दैन।",
        R4: "आज प्रवेश संकेत छैन।",
        R6: "जोखिम र नाफाको अनुपात १:१.५ पुग्दैन।",
        R5: `उपलब्ध समूहमा ${core.positiveGroups} मात्र सकारात्मक छन् — कम्तीमा ${cfg.confirm.minGroupsPositive} उपलब्ध र ${cfg.confirm.minGroupsPositive} सकारात्मक चाहिन्छ।`,
      };
      return { rule: id, reason_ne: ne[id] };
    }
  }
  return null;
}

export function bookClosureInsideWindow(closureDate: string | null, asOf: string, days: number): boolean {
  if (!closureDate) return false;
  const a = new Date(`${asOf}T00:00:00Z`).getTime();
  const c = new Date(`${closureDate}T00:00:00Z`).getTime();
  if (!Number.isFinite(c)) return false;
  const diff = (c - a) / 86_400_000;
  return diff >= 0 && diff <= days;
}

/**
 * Prompt 1.10 §A — Stage 2 (CONFIRMED) requires ALL of:
 * (1) an actual bullish CROSSOVER EVENT of DMA over TMA within the last K
 *     trading days (K = cfg.confirmStage.crossWindowDays, default 3); being
 *     merely "already above" without a recent cross does NOT count, and a
 *     cross older than K days is LATE (not an entry);
 * (2) close above the Supertrend line (ATR period 10, multiplier 1.4, exact);
 * (3) OBV confirmation (rising, above its average or breaking its 10-day
 *     high, no bearish-divergence veto).
 * Stage 1 EARLY is the existing core pick lifecycle (trigger present). Two of
 * the three with a trigger is WATCH, naming the missing condition.
 */
export function evaluateConfirmStage(bars: Bar[], hasTrigger: boolean, cfg: StrategyConfig = STRATEGY_CONFIG): ConfirmEvidence {
  const cs = cfg.confirmStage;
  const closes = bars.map((b) => b.close);
  const dates = bars.map((b) => b.date);
  const last = bars[bars.length - 1];

  const dm = dmaTmaState(closes, dates, cs.dmaPeriod, cs.dmaDisplacement);
  const crossPass = dm.crossDate !== null && dm.daysSinceCross !== null && dm.daysSinceCross <= cs.crossWindowDays && dm.above === true;
  const crossNote = dm.crossDate === null
    ? "DMA/TMA क्रस भएको रेकर्ड भेटिएन — तथ्याङ्क पर्याप्त छैन।"
    : crossPass
      ? `DMA ले TMA माथि काटेको ${dm.daysSinceCross === 0 ? "आजै" : `${dm.daysSinceCross} दिन अघि`} (${dm.crossDate}) — हालको क्रस।`
      : dm.daysSinceCross !== null && dm.daysSinceCross > cs.crossWindowDays
        ? `DMA/TMA क्रस ${dm.crossDate} मा भएको थियो, ${dm.daysSinceCross} दिन भयो — अन्तिम ${cs.crossWindowDays} दिनभित्रको क्रस मात्र पुष्टि हो, यो ढिलो (LATE) हो।`
        : `DMA माथि छ तर हालै क्रस भएको छैन (${dm.crossDate ?? "—"})।`;

  const st = supertrendState(bars, cs.supertrendAtrPeriod, cs.supertrendMultiplier);
  const stPass = st.above === true;
  const stNote = st.line === null
    ? "Supertrend गणना गर्न तथ्याङ्क पर्याप्त छैन।"
    : stPass
      ? `बन्द मूल्य (${last.close.toFixed(2)}) Supertrend रेखा (${st.line.toFixed(2)}, ATR ${cs.supertrendAtrPeriod} × ${cs.supertrendMultiplier}) भन्दा माथि छ।`
      : `बन्द मूल्य (${last.close.toFixed(2)}) Supertrend रेखा (${st.line.toFixed(2)}) भन्दा तल छ।`;

  const ob = obvConfirmation(bars, { avgPeriod: cs.obvAvgPeriod, highLookback: cs.obvHighLookback, divergenceLookback: cs.obvDivergenceLookback });
  const obvPass = ob.confirmed === true;
  const obvNote = ob.confirmed === null
    ? "OBV गणना गर्न तथ्याङ्क पर्याप्त छैन।"
    : obvPass
      ? "OBV उठिरहेको छ" + (ob.tenDayHighBreak ? " र १० दिनको उच्च तोडेको छ" : " र आफ्नो औसतभन्दा माथि छ") + "; विचलन देखिएन।"
      : ob.bearishDivergence
        ? "OBV मा नकारात्मक विचलन छ (मूल्य नयाँ उच्चमा, OBV तल) — पुष्टि रोकियो।"
        : !ob.rising
          ? "OBV उठिरहेको छैन।"
          : "OBV औसतभन्दा तल छ र १० दिनको उच्च तोडेको छैन।";

  const passed = [crossPass, stPass, obvPass].filter(Boolean).length;
  const missing: string[] = [];
  if (!crossPass) missing.push("DMA/TMA हालको क्रस");
  if (!stPass) missing.push("Supertrend भन्दा माथि बन्द");
  if (!obvPass) missing.push("OBV पुष्टि");
  const stage: ConfirmEvidence["stage"] = passed === 3 && hasTrigger ? "CONFIRMED" : passed === 2 && hasTrigger ? "WATCH" : hasTrigger ? "EARLY" : "NONE";
  const note_ne =
    stage === "CONFIRMED"
      ? "Stage 2 पुष्टि: DMA/TMA हालको क्रस + Supertrend माथि बन्द + OBV पुष्टि — तिनै सर्त पूरा।"
      : stage === "WATCH"
        ? `WATCH: ३ मध्ये २ सर्त पूरा; बाँकी: ${missing.join(", ")}। यो पूरा भएमा Stage 2 पुष्टि हुन्छ।`
        : stage === "EARLY"
          ? `Stage 1 EARLY मात्र: पुष्टिका लागि बाँकी — ${missing.join(", ") || "—"}।`
          : "आज प्रवेश संकेत छैन — पुष्टि लागू हुँदैन।";
  return {
    stage,
    cross: { pass: crossPass, cross_date: dm.crossDate, days_since_cross: dm.daysSinceCross, window_days: cs.crossWindowDays, note_ne: crossNote },
    supertrend: { pass: stPass, line: st.line, close: last.close, atr_period: cs.supertrendAtrPeriod, multiplier: cs.supertrendMultiplier, note_ne: stNote },
    obv: { pass: obvPass, rising: ob.rising, above_avg: ob.aboveAvg, ten_day_high_break: ob.tenDayHighBreak, bearish_divergence_veto: ob.bearishDivergence, note_ne: obvNote },
    missing,
    note_ne,
  };
}

/** Build the public pick object from a passed evaluation. */
export function assemblePick(args: {
  symbol: string;
  name: string;
  sector: string | null;
  core: CoreResult;
  regime: Regime;
  cfg: StrategyConfig;
  asOf: string;
  validUntil: string;
  generatedAt: number;
  evidenceId: string;
  status: "experimental" | "verified";
  backtest: LevelPick["backtest"];
  confidence: { pct: number | null; note_ne: string };
}): LevelPick {
  const { core, regime, cfg, asOf, validUntil, generatedAt, evidenceId, backtest } = args;
  const levels = core.levels!;
  const trigger = core.trigger!;
  const risk = levels.riskPerShare;
  const rr = levels.rewardRiskT1;
  const targets: LevelPick["targets"] = [
    { label: "T1", zone: { low: levels.targets.T1, high: round2(levels.targets.T1 + 0.3 * (levels.atr ?? 0)) }, rMultiple: cfg.exits.t1R, reachRatePct: backtest?.hitRateT1Pct ?? null, reachSamples: backtest?.trades ?? null },
    { label: "T2", zone: { low: levels.targets.T2, high: round2(levels.targets.T2 + 0.3 * (levels.atr ?? 0)) }, rMultiple: cfg.exits.t2R, reachRatePct: backtest?.hitRateT2Pct ?? null, reachSamples: backtest?.trades ?? null },
  ];
  const grade: "A" | "B" | "C" =
    core.positiveGroups === 5 && (backtest?.trades ?? 0) >= 60 && (rr ?? 0) >= 2
      ? "A"
      : core.positiveGroups >= 4 && (backtest?.trades ?? 0) >= cfg.abstain.minBacktestSamples
        ? "B"
        : "C";
  const reasons_ne = [
    `मूल्य ५० र २०० दिनको औसतभन्दा माथि छ र २०० दिनको औसत उठिरहेको छ (${core.leader.sma200?.toFixed(2) ?? "—"} माथि)।`,
    `३ महिनामा ${core.leader.retShort?.toFixed(1) ?? "—"}% र ६ महिनामा ${core.leader.retLong?.toFixed(1) ?? "—"}% — सूचकाङ्क र क्षेत्रभन्दा माथि।`,
    trigger.note_ne,
    `उपलब्ध समूहमध्ये ${core.positiveGroups} सकारात्मक छन् (${core.groups.filter((g) => g.available).length}/५ समूहको तथ्याङ्क उपलब्ध)।`,
    core.confirmStage.note_ne,
    `जोखिम प्रति सेयर रु ${risk.toFixed(2)}; पहिलो लक्ष्यसम्म जोखिम:नाफा १:${rr?.toFixed(2) ?? "—"}; किन्ने क्षेत्र ${levels.buyZone.low.toFixed(2)}–${levels.buyZone.high.toFixed(2)}।`,
  ];
  const oneLine =
    trigger.kind === "breakout"
      ? `${args.symbol}: हैरानी साँघुरिएपछि ${trigger.triggerLevel.toFixed(2)} माथि बलियो कारोबारमा बन्द — ${levels.buyZone.low.toFixed(2)}–${levels.buyZone.high.toFixed(2)} क्षेत्रमा किन्ने अवसर देखिन्छ।`
      : `${args.symbol}: २० दिनको औसतमा झरेर फर्कियो — ${levels.buyZone.low.toFixed(2)}–${levels.buyZone.high.toFixed(2)} क्षेत्रमा किन्ने अवसर देखिन्छ।`;

  return {
    pick_id: `${cfg.version}:${args.symbol}:${asOf}`,
    generated_at: generatedAt,
    scan_date: asOf,
    symbol: args.symbol,
    name: args.name,
    sector: args.sector,
    strategy_version: cfg.version,
    status: args.status,
    grade,
    buy_zone: levels.buyZone,
    do_not_chase: levels.doNotChase,
    stop_zone: levels.stopZone,
    targets,
    reward_risk: rr,
    hold_min_days: cfg.exits.minHoldTradingDays,
    hold_target_days: cfg.exits.targetHoldDays,
    time_stop_days: cfg.exits.timeStopDays,
    valid_until: validUntil,
    evidence_snapshot_id: evidenceId,
    reasons_ne,
    reason_one_line_ne: oneLine,
    trigger: trigger.kind,
    confidence_pct: args.confidence.pct,
    confidence_note_ne: args.confidence.note_ne,
    entry_ref: levels.entryRef,
    ltp: round2(levels.entryRef),
    atr: levels.atr,
    regime: { name: regime.name, note_ne: regime.note_ne },
    evidence: { id: evidenceId, scanDate: asOf, symbol: args.symbol, strategyVersion: cfg.version, rules: core.rules, inputs: {}, createdAt: generatedAt },
    backtest,
    outcome: { orderState: "none", fillSummary: null, result: null, netPnlRs: null },
    risks_ne: [
      "स्टप क्षेत्रभन्दा तल बन्द भएमा योजना रद्द हुन्छ।",
      "बजार सीमामा लक भएको दिन स्टप पनि नचल्न सक्छ।",
      "५ कारोबार दिनभन्दा छिटो बेच्नु हुँदैन; तर स्टप क्षेत्र वा बजारको अवस्था बिग्रिएमा तुरुन्त निस्कन सकिन्छ।",
      "पातलो कारोबार भएको शेयर बेच्न केही दिन लाग्न सक्छ।",
    ],
    scenarios: [
      { kind: "base", text_ne: `मूल्य ${levels.buyZone.low.toFixed(2)}–${levels.buyZone.high.toFixed(2)} क्षेत्रमा रह्यो भने पहिलो लक्ष्य ${levels.targets.T1.toFixed(2)} सम्म जाने आधारभूत अवस्था हो।` },
      { kind: "bull", text_ne: `${levels.doNotChase.toFixed(2)} भन्दा माथि नताक्नुहोस्; त्यसभन्दा माथि दोस्रो लक्ष्य ${levels.targets.T2.toFixed(2)} सम्म जान सक्छ।` },
      { kind: "failure", text_ne: `मूल्य ${levels.stopZone.high.toFixed(2)} भन्दा तल बन्द भयो भने कारण सकियो — बाहिर निस्कने।` },
    ],
    key_levels: [
      { label_ne: "किन्ने क्षेत्र", price: levels.buyZone.high },
      { label_ne: "नताक्ने तह", price: levels.doNotChase },
      { label_ne: "स्टप क्षेत्र", price: levels.stopZone.high },
      { label_ne: "पहिलो लक्ष्य (T1)", price: levels.targets.T1 },
      { label_ne: "दोस्रो लक्ष्य (T2)", price: levels.targets.T2 },
      { label_ne: "नजिकको प्रतिरोध", price: levels.nearestResistance },
      { label_ne: "Supertrend रेखा", price: core.confirmStage.supertrend.line },
    ],
    confirm_stage: core.confirmStage,
  };
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export { STRATEGY_CONFIG };
