// ─── Breakout0 pure structure modules (Prompt 1.10 §B) ──────────────────────
// Deterministic functions over real daily bars. No future bars, no wall clock.
// B-FIB (golden rules), B-PIVOT (weekly/monthly + CPR), confluence, volume,
// bullish breakout / bearish breakdown, and the false-breakout filter.

import { atr } from "@/lib/level-trading/indicators";
import { isLimitLock } from "@/lib/level-trading/marketRules";
import type { Bar } from "@/lib/level-trading/types";
import { BREAKOUT0_CONFIG, type Breakout0Config } from "./config";

export type SwingPoint = { index: number; date: string; price: number; kind: "high" | "low" };

/**
 * Fixed swing detection: a bar is a swing high when its high is the maximum of
 * the (2·confirmBars+1)-bar centred window; symmetric for lows. Only confirmed
 * swings (bars after the point exist in the input) are returned — the caller
 * passes bars up to the decision date, so nothing peeks into the future.
 */
export function detectSwings(bars: Bar[], confirmBars = 2, lookbackBars = 120): SwingPoint[] {
  const n = bars.length;
  const start = Math.max(0, n - lookbackBars);
  const out: SwingPoint[] = [];
  for (let i = start; i < n; i++) {
    const lo = Math.max(0, i - confirmBars);
    const hi = Math.min(n - 1, i + confirmBars);
    if (i - lo < confirmBars || hi - i < confirmBars) continue; // unconfirmed edge
    let isHigh = true;
    let isLow = true;
    for (let j = lo; j <= hi; j++) {
      if (j === i) continue;
      if (bars[j].high > bars[i].high) isHigh = false;
      if (bars[j].low < bars[i].low) isLow = false;
    }
    if (isHigh) out.push({ index: i, date: bars[i].date, price: bars[i].high, kind: "high" });
    else if (isLow) out.push({ index: i, date: bars[i].date, price: bars[i].low, kind: "low" });
  }
  return out;
}

// ─── B-FIB ───────────────────────────────────────────────────────────────────

export type FibLeg = {
  low: number;
  high: number;
  lowDate: string;
  highDate: string;
  /** Retracement prices: high − ratio·(high−low). */
  retracements: Record<string, number>;
  goldenPocket: { low: number; high: number };
  lastSupport: number;
  /** Extension targets from the leg origin: low + ratio·(high−low). */
  extensions: Record<string, number>;
};

/** Latest COMPLETED impulse leg: last swing low followed by a higher swing high. */
export function latestImpulseLeg(bars: Bar[], cfg: Breakout0Config = BREAKOUT0_CONFIG): FibLeg | null {
  const swings = detectSwings(bars, cfg.swing.confirmBars, cfg.swing.lookbackBars);
  let low: SwingPoint | null = null;
  let high: SwingPoint | null = null;
  for (let i = swings.length - 1; i >= 0; i--) {
    if (swings[i].kind === "high") {
      high = swings[i];
      for (let j = i - 1; j >= 0; j--) {
        if (swings[j].kind === "low" && swings[j].price < high.price) {
          low = swings[j];
          break;
        }
      }
      break;
    }
  }
  if (!low || !high || !(high.price > low.price)) return null;
  const range = high.price - low.price;
  const ret: Record<string, number> = {};
  for (const r of cfg.fib.retracements) ret[String(r)] = high.price - r * range;
  const ext: Record<string, number> = {};
  for (const e of cfg.fib.extensions) ext[String(e)] = low.price + e * range;
  return {
    low: low.price,
    high: high.price,
    lowDate: low.date,
    highDate: high.date,
    retracements: ret,
    goldenPocket: { low: high.price - cfg.fib.goldenPocket[1] * range, high: high.price - cfg.fib.goldenPocket[0] * range },
    lastSupport: high.price - cfg.fib.lastSupport * range,
    extensions: ext,
  };
}

/** Retracement ratio of a price inside the leg (0 at swing high, 1 at swing low). */
export function retracementRatio(leg: FibLeg, price: number): number | null {
  const range = leg.high - leg.low;
  if (!(range > 0)) return null;
  return (leg.high - price) / range;
}

// ─── B-PIVOT ─────────────────────────────────────────────────────────────────

export type PivotSet = {
  PP: number;
  R1: number;
  R2: number;
  R3: number;
  S1: number;
  S2: number;
  S3: number;
  /** CPR width = R1 − S1 (classic). */
  cprWidth: number;
};

/** Classic floor pivots from one period's H/L/C. */
export function classicPivots(h: number, l: number, c: number): PivotSet {
  const pp = (h + l + c) / 3;
  const r1 = 2 * pp - l;
  const s1 = 2 * pp - h;
  return {
    PP: pp,
    R1: r1,
    R2: pp + (h - l),
    R3: h + 2 * (pp - l),
    S1: s1,
    S2: pp - (h - l),
    S3: l - 2 * (h - pp),
    cprWidth: r1 - s1,
  };
}

/** Fibonacci floor pivots from one period's H/L/C. */
export function fibonacciPivots(h: number, l: number, c: number): PivotSet {
  const pp = (h + l + c) / 3;
  const w = h - l;
  return {
    PP: pp,
    R1: pp + 0.382 * w,
    R2: pp + 0.618 * w,
    R3: pp + 1.0 * w,
    S1: pp - 0.382 * w,
    S2: pp - 0.618 * w,
    S3: pp - 1.0 * w,
    cprWidth: 0.764 * w,
  };
}

/** ISO-week key (yyyy-Www) for a bar date — used to group the previous week. */
export function weekKey(dateIso: string): string {
  const d = new Date(`${dateIso}T00:00:00Z`);
  const day = (d.getUTCDay() + 6) % 7; // Mon=0
  const thursday = new Date(d);
  thursday.setUTCDate(d.getUTCDate() - day + 3);
  const firstThursday = new Date(Date.UTC(thursday.getUTCFullYear(), 0, 4));
  const fday = (firstThursday.getUTCDay() + 6) % 7;
  firstThursday.setUTCDate(firstThursday.getUTCDate() - fday + 3);
  const week = 1 + Math.round((thursday.getTime() - firstThursday.getTime()) / (7 * 86_400_000));
  return `${thursday.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

export type PivotContext = {
  weeklyClassic: PivotSet | null;
  weeklyFib: PivotSet | null;
  monthlyClassic: PivotSet | null;
  monthlyFib: PivotSet | null;
  /** CPR width percentile (0–100) of the weekly CPR vs recent weeks; null if unknown. */
  weeklyCprPercentile: number | null;
  narrowCpr: boolean | null;
  aboveWeeklyPp: boolean | null;
  aboveWeeklyCpr: boolean | null;
};

/** Previous COMPLETED week/month H/L/C pivots + CPR percentile. */
export function pivotContext(bars: Bar[], cfg: Breakout0Config = BREAKOUT0_CONFIG): PivotContext {
  const none: PivotContext = { weeklyClassic: null, weeklyFib: null, monthlyClassic: null, monthlyFib: null, weeklyCprPercentile: null, narrowCpr: null, aboveWeeklyPp: null, aboveWeeklyCpr: null };
  if (bars.length < 10) return none;
  const last = bars[bars.length - 1];
  const curWeek = weekKey(last.date);
  const curMonth = last.date.slice(0, 7);

  const agg = (list: Bar[]) => {
    if (!list.length) return null;
    return { h: Math.max(...list.map((b) => b.high)), l: Math.min(...list.map((b) => b.low)), c: list[list.length - 1].close };
  };
  const prevWeekBars = bars.filter((b) => weekKey(b.date) < curWeek);
  const lastWeekKey = prevWeekBars.length ? weekKey(prevWeekBars[prevWeekBars.length - 1].date) : null;
  const weekAgg = lastWeekKey ? agg(prevWeekBars.filter((b) => weekKey(b.date) === lastWeekKey)) : null;
  const prevMonthBars = bars.filter((b) => b.date.slice(0, 7) < curMonth);
  const lastMonthKey = prevMonthBars.length ? prevMonthBars[prevMonthBars.length - 1].date.slice(0, 7) : null;
  const monthAgg = lastMonthKey ? agg(prevMonthBars.filter((b) => b.date.slice(0, 7) === lastMonthKey)) : null;

  const weeklyClassic = weekAgg ? classicPivots(weekAgg.h, weekAgg.l, weekAgg.c) : null;
  const weeklyFib = weekAgg ? fibonacciPivots(weekAgg.h, weekAgg.l, weekAgg.c) : null;
  const monthlyClassic = monthAgg ? classicPivots(monthAgg.h, monthAgg.l, monthAgg.c) : null;
  const monthlyFib = monthAgg ? fibonacciPivots(monthAgg.h, monthAgg.l, monthAgg.c) : null;

  // CPR percentile: weekly classic CPR width vs the last N completed weeks.
  let percentile: number | null = null;
  if (weeklyClassic) {
    const byWeek = new Map<string, Bar[]>();
    for (const b of bars) {
      const k = weekKey(b.date);
      if (!byWeek.has(k)) byWeek.set(k, []);
      byWeek.get(k)!.push(b);
    }
    const keys = [...byWeek.keys()].filter((k) => k < curWeek).sort();
    const widths: number[] = [];
    for (const k of keys.slice(-cfg.pivot.cprLookbackWeeks)) {
      const a = agg(byWeek.get(k)!);
      if (a) widths.push(classicPivots(a.h, a.l, a.c).cprWidth);
    }
    if (widths.length >= 8) {
      const below = widths.filter((w) => w <= weeklyClassic.cprWidth).length;
      percentile = Math.round((below / widths.length) * 100);
    }
  }
  return {
    weeklyClassic,
    weeklyFib,
    monthlyClassic,
    monthlyFib,
    weeklyCprPercentile: percentile,
    narrowCpr: percentile === null ? null : percentile <= cfg.pivot.narrowCprPercentile,
    aboveWeeklyPp: weeklyClassic ? last.close > weeklyClassic.PP : null,
    aboveWeeklyCpr: weeklyClassic ? last.close > weeklyClassic.R1 && last.close < weeklyClassic.R1 + weeklyClassic.cprWidth : null,
  };
}

// ─── Confluence ──────────────────────────────────────────────────────────────

export type LevelFamily = "pivot" | "fib" | "swing" | "base";

export type ConfluenceZone = {
  price: number;
  /** Independent families whose levels fall inside the tolerance. */
  families: LevelFamily[];
  members: Array<{ family: LevelFamily; label: string; price: number }>;
  /** Quality score: number of independent families (higher = stronger zone). */
  score: number;
};

/**
 * Cluster levels from independent families that fall within `toleranceAtr`×ATR
 * of each other. A zone needs at least `minFamiliesForZone` distinct families.
 */
export function confluenceZones(
  levels: Array<{ family: LevelFamily; label: string; price: number }>,
  atrValue: number | null,
  cfg: Breakout0Config = BREAKOUT0_CONFIG,
): ConfluenceZone[] {
  if (atrValue === null || !(atrValue > 0) || !levels.length) return [];
  const tol = cfg.confluence.toleranceAtr * atrValue;
  const sorted = [...levels].filter((l) => Number.isFinite(l.price)).sort((a, b) => a.price - b.price);
  const zones: ConfluenceZone[] = [];
  let cluster: typeof sorted = [];
  const flush = () => {
    if (cluster.length < 2) return;
    const families = [...new Set(cluster.map((c) => c.family))];
    if (families.length < cfg.confluence.minFamiliesForZone) return;
    const price = cluster.reduce((s, c) => s + c.price, 0) / cluster.length;
    zones.push({ price, families, members: cluster.map((c) => ({ family: c.family, label: c.label, price: c.price })), score: families.length });
  };
  for (const lv of sorted) {
    if (cluster.length && Math.abs(lv.price - cluster[cluster.length - 1].price) > tol) {
      flush();
      cluster = [];
    }
    cluster.push(lv);
  }
  flush();
  return zones.sort((a, b) => b.score - a.score || Math.abs(a.price) - Math.abs(b.price));
}

// ─── Volume ──────────────────────────────────────────────────────────────────

export type LiquidityBucket = "low" | "mid" | "high";

export function liquidityBucket(avgTurnoverRs: number | null, cfg: Breakout0Config = BREAKOUT0_CONFIG): LiquidityBucket {
  if (avgTurnoverRs === null || !Number.isFinite(avgTurnoverRs)) return "mid";
  if (avgTurnoverRs < cfg.volume.bucketTurnoverRs.lowMax) return "low";
  if (avgTurnoverRs < cfg.volume.bucketTurnoverRs.midMax) return "mid";
  return "high";
}

export type VolumeCheck = {
  breakoutMultiple: number;
  bucket: LiquidityBucket;
  /** Breakout-day volume ≥ configured multiple of the 20-day average. */
  pass: boolean | null;
  factor: number | null;
  /** Dry-up during the base (last `baseBars` avg ≤ dryUpRatio × 20-day avg). */
  dryUp: boolean | null;
  /** Heavy-volume reversal bar (big down day) in the recent window. */
  heavyReversalBar: boolean;
};

export function volumeCheck(bars: Bar[], cfg: Breakout0Config = BREAKOUT0_CONFIG): VolumeCheck {
  const n = bars.length;
  const last = bars[n - 1];
  const prev20 = bars.slice(-21, -1);
  const avgVol20 = prev20.length ? prev20.reduce((s, b) => s + b.volume, 0) / prev20.length : 0;
  const avgTurnover = prev20.length ? prev20.reduce((s, b) => s + b.close * b.volume, 0) / prev20.length : null;
  const bucket = liquidityBucket(avgTurnover, cfg);
  const required = cfg.volume.breakoutMultiple[bucket];
  const factor = avgVol20 > 0 ? last.volume / avgVol20 : null;
  const baseSlice = bars.slice(-cfg.base.lookbackBars - 1, -1);
  const baseAvg = baseSlice.length ? baseSlice.reduce((s, b) => s + b.volume, 0) / baseSlice.length : null;
  const dryUp = baseAvg !== null && avgVol20 > 0 ? baseAvg <= cfg.volume.dryUpRatio * avgVol20 : null;
  let heavyReversalBar = false;
  for (const b of bars.slice(-5)) {
    if (avgVol20 > 0 && b.volume >= cfg.volume.heavyReversalVolumeMultiple * avgVol20 && b.close < b.open) heavyReversalBar = true;
  }
  return {
    breakoutMultiple: required,
    bucket,
    pass: factor === null ? null : factor >= required,
    factor,
    dryUp,
    heavyReversalBar,
  };
}

// ─── Structure breaks (both directions) ─────────────────────────────────────

export type StructureBreak = {
  kind: "BREAKOUT" | "BREAKDOWN" | "PRE_BREAKOUT" | null;
  /** The level that was broken (prior swing high / N-day high, or low). */
  level: number | null;
  levelLabel: string | null;
  /** True when a major prior range low was broken (distribution evidence). */
  rangeLowBroken: boolean;
  note_ne: string;
};

export function structureBreak(bars: Bar[], cfg: Breakout0Config = BREAKOUT0_CONFIG): StructureBreak {
  const n = bars.length;
  const last = bars[n - 1];
  const swings = detectSwings(bars.slice(0, n - 1), cfg.swing.confirmBars, cfg.swing.lookbackBars);
  const priorSwingHigh = [...swings].reverse().find((s) => s.kind === "high");
  const priorSwingLow = [...swings].reverse().find((s) => s.kind === "low");
  const nDayHigh = Math.max(...bars.slice(-cfg.structure.breakoutLookbackBars - 1, -1).map((b) => b.high));
  const nDayLow = Math.min(...bars.slice(-cfg.structure.breakdownLookbackBars - 1, -1).map((b) => b.low));
  const rangeLow = Math.min(...bars.slice(-cfg.structure.rangeLowLookbackBars).map((b) => b.low));

  if (priorSwingHigh && last.close > priorSwingHigh.price) {
    return { kind: "BREAKOUT", level: priorSwingHigh.price, levelLabel: `अघिल्लो झुलन उच्च (${priorSwingHigh.date})`, rangeLowBroken: false, note_ne: `बन्द मूल्य अघिल्लो झुलन उच्च ${priorSwingHigh.price.toFixed(2)} माथि छ।` };
  }
  if (last.close > nDayHigh) {
    return { kind: "BREAKOUT", level: nDayHigh, levelLabel: `${cfg.structure.breakoutLookbackBars}-दिने उच्च`, rangeLowBroken: false, note_ne: `बन्द मूल्य ${cfg.structure.breakoutLookbackBars} दिनको उच्च ${nDayHigh.toFixed(2)} माथि छ।` };
  }
  if (priorSwingLow && last.close < priorSwingLow.price) {
    const rangeLowBroken = last.close < rangeLow;
    return { kind: "BREAKDOWN", level: priorSwingLow.price, levelLabel: `अघिल्लो झुलन न्यून (${priorSwingLow.date})`, rangeLowBroken, note_ne: `बन्द मूल्य अघिल्लो झुलन न्यून ${priorSwingLow.price.toFixed(2)} तल छ — ब्रेकडाउन / सावधानी।` };
  }
  if (last.close < nDayLow) {
    return { kind: "BREAKDOWN", level: nDayLow, levelLabel: `${cfg.structure.breakdownLookbackBars}-दिने न्यून`, rangeLowBroken: last.close < rangeLow, note_ne: `बन्द मूल्य ${cfg.structure.breakdownLookbackBars} दिनको न्यून ${nDayLow.toFixed(2)} तल छ — ब्रेकडाउन / सावधानी।` };
  }
  return { kind: null, level: null, levelLabel: null, rangeLowBroken: false, note_ne: "आज माथि वा तलको संरचना भत्किएको छैन।" };
}

// ─── False-breakout filter (applied BEFORE display) ─────────────────────────

export type BreakoutGrade = "A" | "B" | "HIDDEN";

export type FilterCheck = { key: string; label_ne: string; hard: boolean; pass: boolean | null; note_ne: string };

export type BreakoutAssessment = {
  grade: BreakoutGrade;
  /** True = the breakout is shown (A or B); HIDDEN must not be displayed. */
  visible: boolean;
  checks: FilterCheck[];
  /** One soft condition missing → B. Any hard failure → HIDDEN. */
  hardFailures: string[];
  softMisses: string[];
  markedUpperLimitLock: boolean;
  note_ne: string;
};

/**
 * FALSE-BREAKOUT FILTER. Grade A = all conditions; B = one soft condition
 * missing (labeled); HIDDEN = fails any hard condition.
 * This filter REDUCES false breakouts; it cannot eliminate them.
 */
export function assessBreakout(args: {
  bars: Bar[];
  level: number;
  pivotPP: number | null;
  confluence: ConfluenceZone[];
  overheadConfluenceWithinAtr: boolean;
  breadthAdvanceShare: number | null;
  falseBreakRateShrunk: number | null; // 0–1, shrunk toward the sector mean
  cfg?: Breakout0Config;
}): BreakoutAssessment {
  const cfg = args.cfg ?? BREAKOUT0_CONFIG;
  const bars = args.bars;
  const n = bars.length;
  const last = bars[n - 1];
  const prev = bars[n - 2];
  const a = atr(bars, 14);
  const vol = volumeCheck(bars, cfg);
  const checks: FilterCheck[] = [];

  const bufferNeed = a !== null ? cfg.filter.closeBufferAtr * a : 0;
  checks.push({
    key: "close_beyond_buffer",
    label_ne: "बन्द मूल्य (बफरसहित स्तरभन्दा माथि)",
    hard: true,
    pass: last.close > args.level + bufferNeed,
    note_ne: last.close > args.level + bufferNeed ? `बन्द ${last.close.toFixed(2)} > स्तर ${args.level.toFixed(2)} + बफर ${bufferNeed.toFixed(2)}।` : `बन्द ${last.close.toFixed(2)} स्तर ${args.level.toFixed(2)} भन्दा पर्याप्त माथि छैन।`,
  });
  checks.push({
    key: "volume_threshold",
    label_ne: "ब्रेकआउट कारोबार (कन्फिग multiple)",
    hard: true,
    pass: vol.pass,
    note_ne: vol.factor === null ? "कारोबार तथ्याङ्क पर्याप्त छैन।" : `कारोबार औसतको ${vol.factor.toFixed(2)} गुणा (चाहिने ≥${vol.breakoutMultiple}×, ${vol.bucket} bucket)।`,
  });
  const range = last.high - last.low;
  const closePos = range > 0 ? (last.close - last.low) / range : null;
  const upperPart = closePos !== null && closePos >= cfg.filter.closePositionMin;
  checks.push({
    key: "close_upper_part",
    label_ne: "बन्द दिनको माथिल्लो भागमा",
    hard: true,
    pass: upperPart,
    note_ne: closePos === null ? "दिनको दायरा छैन।" : `बन्द दिनको ${(closePos * 100).toFixed(0)}% स्थानमा (चाहिने ≥${Math.round(cfg.filter.closePositionMin * 100)}%)।`,
  });
  const extended = args.pivotPP !== null && a !== null && last.close - args.pivotPP > cfg.filter.maxExtensionAtr * a;
  checks.push({
    key: "not_extended",
    label_ne: "पिभोटबाट ~१ ATR भन्दा बढी फैलिएको छैन",
    hard: true,
    pass: args.pivotPP === null || a === null ? null : !extended,
    note_ne: extended ? "मूल्य पिभोटबाट धेरै माथि फैलिएको छ — रिटेस्ट कुर्नुहोस्।" : "विस्तार स्वीकार्य सीमाभित्र छ।",
  });
  const breadthOk = args.breadthAdvanceShare === null ? null : args.breadthAdvanceShare >= cfg.filter.breadthCollapseAdvanceShare;
  checks.push({
    key: "breadth_not_collapsing",
    label_ne: "बजार विस्तार ध्वस्त भएको छैन",
    hard: true,
    pass: breadthOk,
    note_ne: args.breadthAdvanceShare === null ? "विस्तार तथ्याङ्क उपलब्ध छैन।" : `अग्रिम सेयर हिस्सा ${(args.breadthAdvanceShare * 100).toFixed(0)}%।`,
  });
  checks.push({
    key: "no_overhead_confluence",
    label_ne: "माथि ~१–१.५ ATR भित्र ठूलो कन्फ्लुएन्स छैन",
    hard: false,
    pass: !args.overheadConfluenceWithinAtr,
    note_ne: args.overheadConfluenceWithinAtr ? "माथि नजिकै कन्फ्लुएन्स क्षेत्र छ — गुणस्तर घटाइएको छ।" : "माथि नजिकै ठूलो अवरोध देखिएन।",
  });
  const fbOk = args.falseBreakRateShrunk === null ? null : args.falseBreakRateShrunk <= 0.5;
  checks.push({
    key: "false_break_history",
    label_ne: "यो सेयरको गलत ब्रेक इतिहास स्वीकार्य",
    hard: false,
    pass: fbOk,
    note_ne: args.falseBreakRateShrunk === null ? "इतिहास तथ्याङ्क उपलब्ध छैन।" : `क्षेत्र औसततिर खुम्च्याइएको गलत-ब्रेक दर ${(args.falseBreakRateShrunk * 100).toFixed(0)}%।`,
  });
  const upperLock = prev ? isLimitLock(prev.close, last.close) && last.close >= last.open : false;
  checks.push({
    key: "liquidity_and_lock",
    label_ne: "तरलता / सर्किट-लक जाँच",
    hard: false,
    pass: !upperLock,
    note_ne: upperLock ? "माथिल्लो सीमामा बन्द — यो भरण सकिँदैन (unfillable), चिन्ह लगाइएको छ।" : "सर्किट-लक बन्द देखिएन।",
  });

  const hardFailures = checks.filter((c) => c.hard && c.pass === false).map((c) => c.key);
  const softMisses = checks.filter((c) => !c.hard && c.pass === false).map((c) => c.key);
  const grade: BreakoutGrade = hardFailures.length ? "HIDDEN" : softMisses.length === 1 ? "B" : softMisses.length > 1 ? "B" : "A";
  const note_ne =
    grade === "HIDDEN"
      ? "यो ब्रेकआउट लुकाइएको छ: कडा सर्त असफल भयो। यो फिल्टर गलत ब्रेक घटाउँछ तर पूर्ण रूपमा हटाउन सक्दैन।"
      : grade === "B"
        ? `स्तर B: एउटा नरम सर्त छुटेको छ (${softMisses.join(", ")})। यो फिल्टर गलत ब्रेक घटाउँछ तर पूर्ण रूपमा हटाउन सक्दैन।`
        : "स्तर A: सबै सर्त पूरा। यो फिल्टर गलत ब्रेक घटाउँछ तर पूर्ण रूपमा हटाउन सक्दैन।";
  return { grade, visible: grade !== "HIDDEN", checks, hardFailures, softMisses, markedUpperLimitLock: cfg.filter.markUpperLimitLock && upperLock, note_ne };
}

/** FAILED transition: a shown breakout that closes back below the pivot within N trading days. */
export function failedWithinWindow(breakoutClose: number, pivotPP: number, barsAfter: Bar[], cfg: Breakout0Config = BREAKOUT0_CONFIG): boolean {
  void breakoutClose;
  const win = barsAfter.slice(0, cfg.filter.failureWindowDays);
  return win.some((b) => b.close < pivotPP);
}
