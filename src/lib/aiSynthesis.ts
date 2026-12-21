// ─── AI Stock Analysis: synthesis engine (Prompt 1.10 §C) ───────────────────
// Its OWN lens. It may read the published, STORED signal records (schema
// outputs) of Level Trading and Breakout0 — never their rules or config.
// Those engines never import this file (import-boundary test enforces it).
// Engine signals are ONE evidence group (shown as such; no double counting).
// Everything here is deterministic code over real data; advice only, no orders.

import { getDailyBars, listStockSymbols, findSymbol, queryRows } from "@/lib/charting/store";
import { cleanBars } from "@/lib/level-trading/dataQuality";
import { atr, sma } from "@/lib/level-trading/indicators";
import { sectorFundamentals, fundamentalView } from "@/lib/level-trading/fundamentals";
import { getNews } from "@/lib/fundamental-source";
import { analyzeSentiment } from "@/lib/news-analyzer";
import { calcNetOrderFlowImbalance } from "@/lib/analysis/tickRule";
import { getBrokerNetFlow } from "@/lib/analysis/brokerNetFlow";
import type { Bar } from "@/lib/level-trading/types";
import type { TradePlan } from "@/lib/tradePlanTypes";
import { loadLatestBreakoutSignals } from "@/lib/breakout0/scanner";
import { loadLatestPicksForSymbol } from "@/lib/level-trading/picksStore";
import { STRATEGY_VERSION } from "@/lib/level-trading/config";
import { detectedOrderBlocks } from "./orderBlocks";

export const SYNTHESIS_VERSION = "ai-1.10.0";

export type EvidenceGroup = {
  key: "market" | "engine_signals" | "trend_phase" | "orderflow" | "fundamental" | "news";
  label_ne: string;
  verdict: "bullish" | "bearish" | "neutral" | "unknown";
  note_ne: string;
  /** null when the group has no real data (shown as "—"). */
  score: number | null;
};

export type SynthesisVerdict = {
  version: string;
  symbol: string;
  as_of: string | null;
  generated_at: number;
  /** Early-turn flags first (§C: highlight what changed in the last 1–3 days). */
  changed_last_1_3d_ne: string[];
  phase_ne: string;
  early_turn_ne: string | null;
  distribution_start_ne: string | null;
  bias_tier_ne: string;
  holder_guidance_ne: "hold" | "tighten" | "reduce" | "exit" | null;
  key_levels: Array<{ label_ne: string; price: number | null; source: "orderblock" | "pivot" | "fib" | "confluence" | "engine" }>;
  groups: EvidenceGroup[];
  agreeing_ne: string;
  scenario_ne: string[];
  watch_ne: string[];
  /** C-ORDERFLOW honest labeling. Never presented as fact. */
  orderflow_note_ne: string;
  ms: number;
};

function toBars(rows: Array<{ tradeDate: string; open: number | null; high: number | null; low: number | null; close: number | null; volume: number | null }>): Bar[] {
  return rows
    .filter((r) => r.close !== null && r.close > 0)
    .map((r) => ({
      date: r.tradeDate,
      open: r.open ?? r.close!,
      high: r.high ?? r.close!,
      low: r.low ?? r.close!,
      close: r.close!,
      volume: r.volume ?? 0,
    }));
}

function clamp(n: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, n));
}

/** C-MARKET: NEPSE trend, breadth, turnover, sector rotation, sentiment. */
export async function marketView(): Promise<EvidenceGroup> {
  try {
    const idxRows = await getDailyBars("NEPSE INDEX", 0, 0, 300).catch(() => []);
    const idx = cleanBars(toBars(idxRows));
    if (idx.length < 60) return { key: "market", label_ne: "बजार", verdict: "unknown", note_ne: "सूचकाङ्क तथ्याङ्क पर्याप्त छैन।", score: null };
    const closes = idx.map((b) => b.close);
    const s50 = sma(closes, 50);
    const s200 = sma(closes, 200);
    const last = closes[closes.length - 1];
    const trend = s50 !== null && s200 !== null && last > s50 && last > s200 ? "bullish" : s200 !== null && last < s200 ? "bearish" : "neutral";
    // Breadth from today's stored closes vs yesterday's. One SQL query for
    // all symbols (was one getDailyBars call per symbol = ~600 round trips,
    // which made the whole analysis take 20+ seconds and hang on mobile).
    let adv = 0;
    let dec = 0;
    try {
      const d = await queryRows(
        `SELECT symbol, trade_date, close FROM ohlcv_daily
          WHERE trade_date >= date((SELECT MAX(trade_date) FROM ohlcv_daily), '-7 day')
          AND close IS NOT NULL AND close > 0`,
      ).catch(() => [] as Array<Record<string, unknown>>);
      const latest = new Map<string, { d: string; c: number }>();
      const prev = new Map<string, { d: string; c: number }>();
      for (const r of d) {
        const s = String(r.symbol ?? "");
        const dt = String(r.trade_date ?? "");
        const c = Number(r.close);
        if (!s || !dt || !Number.isFinite(c)) continue;
        const cur = latest.get(s);
        if (!cur || dt > cur.d) { if (cur) prev.set(s, cur); latest.set(s, { d: dt, c }); }
        else { const p = prev.get(s); if (!p || dt > p.d) prev.set(s, { d: dt, c }); }
      }
      for (const [s, l] of latest) {
        const p = prev.get(s);
        if (!p || p.d === l.d) continue;
        if (l.c > p.c) adv++;
        else if (l.c < p.c) dec++;
      }
    } catch {}
    void listStockSymbols;
    const breadthShare = adv + dec > 0 ? adv / (adv + dec) : null;
    const score = clamp((trend === "bullish" ? 2 : trend === "bearish" ? -2 : 0) + (breadthShare === null ? 0 : (breadthShare - 0.5) * 4), -3, 3);
    const verdict = score >= 1 ? "bullish" : score <= -1 ? "bearish" : "neutral";
    return {
      key: "market", label_ne: "बजार",
      verdict,
      note_ne: `नेप्से ${last.toFixed(2)} (${s50 ? `५०-दिने ${s50.toFixed(0)}` : "—"} · ${s200 ? `२००-दिने ${s200.toFixed(0)}` : "—"})${breadthShare !== null ? `; अग्रिम हिस्सा ${(breadthShare * 100).toFixed(0)}%` : ""}।`,
      score: Math.round(score * 10) / 10,
    };
  } catch {
    return { key: "market", label_ne: "बजार", verdict: "unknown", note_ne: "बजार तथ्याङ्क उपलब्ध छैन।", score: null };
  }
}

/** C-ENGINE SIGNALS: reads ONLY stored outputs (schema), never rules/config. */
export async function engineSignalsView(symbol: string): Promise<{ group: EvidenceGroup; ltStage: string | null; boState: string | null; changed_ne: string[] }> {
  const changed: string[] = [];
  let ltStage: string | null = null;
  let boState: string | null = null;
  try {
    const pick = await loadLatestPicksForSymbol(symbol, STRATEGY_VERSION).catch(() => null);
    if (pick) {
      ltStage = pick.confirm_stage?.stage ?? "EARLY";
      changed.push(`Level Trading: ${ltStage} (${pick.scan_date}) — क्रस ${pick.confirm_stage?.cross.cross_date ?? "—"}, ${pick.confirm_stage?.cross.days_since_cross ?? "—"} दिन अघि।`);
    }
  } catch {}
  try {
    const bo = await loadLatestBreakoutSignals().catch(() => null);
    const sig = bo?.signals.find((s) => s.symbol === symbol);
    if (sig) {
      boState = sig.state;
      changed.push(`Breakout0: ${sig.state}${sig.grade ? ` (${sig.grade})` : ""} (${sig.as_of})।`);
      if (sig.state === "BREAKDOWN") changed.push("ब्रेकडाउन / सावधानी — होल्डर चेतावनी।");
      if (sig.state === "FAILED") changed.push("ब्रेकआउट FAILED — सक्रिय सूचीबाट हटाइयो।");
    }
  } catch {}
  if (!ltStage && !boState) {
    return { group: { key: "engine_signals", label_ne: "इन्जिन संकेत (एउटै समूह)", verdict: "unknown", note_ne: "आजका लागि भण्डारण गरिएका इन्जिन संकेत छैनन्।", score: null }, ltStage, boState, changed_ne: changed };
  }
  const bullish = ltStage === "CONFIRMED" || boState === "BREAKOUT";
  const bearish = boState === "BREAKDOWN" || boState === "FAILED";
  const verdict = bullish && !bearish ? "bullish" : bearish ? "bearish" : "neutral";
  return {
    group: {
      key: "engine_signals", label_ne: "इन्जिन संकेत (एउटै समूह)",
      verdict,
      note_ne: `LT ${ltStage ?? "—"} · Breakout0 ${boState ?? "—"}। दुवै इन्जिन एउटै प्रमाण समूह हो — छुट्टै गनिँदैन।`,
      score: bullish && !bearish ? 2 : bearish ? -2 : 0,
    },
    ltStage, boState, changed_ne: changed,
  };
}

/** C-TREND AND PHASE (1.9 classifier/factor panel, reused honestly). */
export function trendPhaseView(bars: Bar[], plan: TradePlan | null): EvidenceGroup {
  if (bars.length < 60) return { key: "trend_phase", label_ne: "प्रवृत्ति र चरण", verdict: "unknown", note_ne: "पर्याप्त तथ्याङ्क छैन।", score: null };
  const closes = bars.map((b) => b.close);
  const a = atr(bars, 14);
  const atrSeries: number[] = [];
  for (let i = 14; i < bars.length; i++) {
    const v = atr(bars.slice(0, i + 1), 14);
    if (v !== null) atrSeries.push(v);
  }
  const atrPct = a !== null && atrSeries.length ? Math.round((atrSeries.filter((v) => v <= a).length / atrSeries.length) * 100) : null;
  const s50 = sma(closes, 50);
  const s200 = sma(closes, 200);
  const last = closes[closes.length - 1];
  const hi52 = Math.max(...bars.slice(-250).map((b) => b.high));
  const lo52 = Math.min(...bars.slice(-250).map((b) => b.low));
  const pos52 = hi52 > lo52 ? Math.round(((last - lo52) / (hi52 - lo52)) * 100) : null;
  const above = s50 !== null && s200 !== null && last > s50 && last > s200;
  const below = s200 !== null && last < s200;
  const verdict = above ? "bullish" : below ? "bearish" : "neutral";
  const phase = above ? "अपट्रेन्ड" : below ? "डाउनट्रेन्ड" : "साइडवेज / संक्रमण";
  void plan;
  return {
    key: "trend_phase", label_ne: "प्रवृत्ति र चरण", verdict,
    note_ne: `${phase} · ATR ${a?.toFixed(2) ?? "—"} (प्रतिशतक ${atrPct ?? "—"}) · ५२-हप्ता स्थान ${pos52 ?? "—"}% · SMA50 ${s50?.toFixed(2) ?? "—"} · SMA200 ${s200?.toFixed(2) ?? "—"}।`,
    score: above ? 1.5 : below ? -1.5 : 0,
  };
}

/** C-FUNDAMENTAL: vs sector medians from DB (EPS/PE/PBV/ROE/growth/dividend). */
export async function fundamentalViewAi(symbol: string, sector: string | null): Promise<EvidenceGroup> {
  try {
    const fv = await fundamentalView(symbol, sector).catch(() => null);
    if (!fv || !fv.available) return { key: "fundamental", label_ne: "मौलिक", verdict: "unknown", note_ne: "कम्पनीको मौलिक तथ्य उपलब्ध छैन — अनुपलब्ध, नकारात्मक होइन।", score: null };
    const verdict = fv.positive ? "bullish" : "neutral";
    return { key: "fundamental", label_ne: "मौलिक", verdict, note_ne: fv.detail_ne, score: fv.positive ? 1 : 0 };
  } catch {
    return { key: "fundamental", label_ne: "मौलिक", verdict: "unknown", note_ne: "मौलिक तथ्य उपलब्ध छैन।", score: null };
  }
}

/** C-NEWS: real stored items only, source dates, decay, no vendor names. */
export async function newsView(symbol: string): Promise<{ group: EvidenceGroup; changed_ne: string[] }> {
  const changed: string[] = [];
  try {
    const items = await getNews(symbol, 8).catch(() => []);
    if (!items.length) return { group: { key: "news", label_ne: "समाचार", verdict: "unknown", note_ne: "यो सेयरको समाचार भण्डारमा छैन।", score: null }, changed_ne: changed };
    const now = Date.now();
    let score = 0;
    let shown = 0;
    for (const it of items) {
      const headline = String(it.headline ?? "");
      const when = Date.parse(String(it.published_at ?? ""));
      const days = Number.isFinite(when) ? (now - when) / 86_400_000 : 999;
      const decay = days <= 3 ? 1 : days <= 10 ? 0.5 : days <= 30 ? 0.2 : 0;
      if (decay === 0) continue;
      const s = analyzeSentiment(headline);
      score += (s === "positive" ? 1 : s === "negative" ? -1 : 0) * decay;
      if (days <= 3) changed.push(`समाचार (${String(it.published_at ?? "—").slice(0, 10)}): ${headline.slice(0, 80)}`);
      shown++;
    }
    const verdict = shown === 0 ? "unknown" : score > 0.3 ? "bullish" : score < -0.3 ? "bearish" : "neutral";
    return {
      group: { key: "news", label_ne: "समाचार", verdict, note_ne: shown ? `हालका ${shown} वटा वास्तविक समाचार (पुराना क्षय गरिएका); सन्तुलन ${score > 0 ? "+" : ""}${score.toFixed(1)}।` : "हालका वास्तविक समाचार छैनन्।", score: shown ? Math.round(clamp(score, -2, 2) * 10) / 10 : null },
      changed_ne: changed,
    };
  } catch {
    return { group: { key: "news", label_ne: "समाचार", verdict: "unknown", note_ne: "समाचार उपलब्ध छैन।", score: null }, changed_ne: changed };
  }
}

/** C-ORDERFLOW: deterministic blocks + broker net + tick-rule "(est.)" + fresh depth only. */
export async function orderflowView(symbol: string, bars: Bar[], asOf: string | null): Promise<{ group: EvidenceGroup; blocks: ReturnType<typeof detectedOrderBlocks>; note_ne: string }> {
  const blocks = detectedOrderBlocks(bars);
  const parts: string[] = [];
  let score = 0;
  let known = false;
  // Broker net (real stored aggregates) — concentration, not a price prediction.
  try {
    const date = asOf ?? bars[bars.length - 1]?.date;
    if (date) {
      const flows = await getBrokerNetFlow(date, symbol).catch(() => []);
      if (flows.length) {
        const net = flows.reduce((s, f) => s + f.netAmt, 0);
        const gross = flows.reduce((s, f) => s + Math.abs(f.netAmt), 0);
        const conc = gross > 0 ? Math.max(...flows.map((f) => Math.abs(f.netAmt))) / gross : 0;
        parts.push(`ब्रोकर नेट ${net >= 0 ? "+" : ""}${Math.round(net).toLocaleString("en-IN")} (केन्द्रितता ${(conc * 100).toFixed(0)}%)।`);
        score += net > 0 ? 0.5 : net < 0 ? -0.5 : 0;
        known = true;
      }
    }
  } catch {}
  // Tick-rule estimate — always labeled "(est.)", never a fact.
  try {
    const date = asOf ?? bars[bars.length - 1]?.date;
    if (date) {
      const imb = await calcNetOrderFlowImbalance(symbol, date).catch(() => null);
      if (imb && (imb.buyVolume > 0 || imb.sellVolume > 0)) {
        parts.push(`टिक-नियम किनबेच अनुमान (est.): नेट ${imb.netImbalance >= 0 ? "+" : ""}${Math.round(imb.netImbalance)}।`);
      }
    }
  } catch {}
  if (blocks.length) {
    const nearest = blocks[blocks.length - 1];
    parts.push(`अन्तिम अस्वीकृत क्षेत्र ${nearest.low.toFixed(2)}–${nearest.high.toFixed(2)} (${nearest.date})।`);
  }
  // Live depth: only when fresh depth exists (never invented). The depth API
  // is request-scoped; without a fresh snapshot we say so honestly.
  parts.push("लाइभ गहिराइ ताजा हुँदा मात्र प्रयोग हुन्छ; अहिले उपलब्ध छैन।");
  const verdict = !known && !blocks.length ? "unknown" : score > 0 ? "bullish" : score < 0 ? "bearish" : "neutral";
  return {
    group: { key: "orderflow", label_ne: "अर्डर फ्लो", verdict, note_ne: parts.join(" ") || "अर्डर-फ्लो तथ्याङ्क उपलब्ध छैन।", score: known ? Math.round(clamp(score, -2, 2) * 10) / 10 : null },
    blocks,
    note_ne: "अर्डर ब्लकहरू कमजोर प्रमाण भएको लोकप्रिय अवधारणा हो — क्यालिब्रेसन बिना निर्णयमा प्रयोग हुँदैन (display-only)। टिक-नियम तथ्याङ्क (est.) हो, तथ्य होइन।",
  };
}

/** C-VERDICT: weighted synthesis; early changes first; holder guidance. */
export async function buildSynthesis(symbolRaw: string, plan: TradePlan | null): Promise<SynthesisVerdict> {
  const t0 = Date.now();
  const symbol = symbolRaw.trim().toUpperCase();
  const info = await findSymbol(symbol).catch(() => null);
  const rows = await getDailyBars(symbol, 0, 0, 1500).catch(() => []);
  const bars = cleanBars(toBars(rows));
  const asOf = bars[bars.length - 1]?.date ?? null;
  const sector = info?.sector ?? null;

  const [market, engine, news, fundamental, orderflow] = await Promise.all([
    marketView().catch(() => ({ key: "market" as const, label_ne: "बजार", verdict: "unknown" as const, note_ne: "—", score: null })),
    engineSignalsView(symbol),
    newsView(symbol),
    fundamentalViewAi(symbol, sector),
    orderflowView(symbol, bars, asOf),
  ]);
  const trend = trendPhaseView(bars, plan);
  const groups: EvidenceGroup[] = [market, trend, engine.group, orderflow.group, fundamental, news.group];

  // Last 1–3 day changes (early-turn priority).
  const changed: string[] = [...engine.changed_ne, ...news.changed_ne];
  if (bars.length >= 4) {
    const r3 = bars.slice(-3);
    const ret3 = (r3[r3.length - 1].close / r3[0].close - 1) * 100;
    changed.push(`पछिल्ला ३ दिन: ${ret3 >= 0 ? "+" : ""}${ret3.toFixed(1)}%।`);
    const avgVol20 = bars.slice(-21, -1).reduce((s, b) => s + b.volume, 0) / 20;
    const lastVol = bars[bars.length - 1].volume;
    if (avgVol20 > 0 && lastVol >= 1.8 * avgVol20 && bars[bars.length - 1].close > bars[bars.length - 1].open) changed.push("आजको कारोबार औसतभन्दा धेरै बढी र माथि बन्द — नयाँ चासो हुन सक्छ।");
    if (avgVol20 > 0 && lastVol >= 1.8 * avgVol20 && bars[bars.length - 1].close < bars[bars.length - 1].open) changed.push("आजको कारोबार औसतभन्दा धेरै बढी र तल बन्द — सावधानी।");
  }

  const sum = groups.reduce((s, g) => s + (g.score ?? 0), 0);
  const known = groups.filter((g) => g.score !== null).length;
  const bias_tier_ne = known === 0 ? "— (प्रमाण छैन)" : sum >= 4 ? "बलियो माथि" : sum >= 1.5 ? "माथि तर्फ" : sum <= -4 ? "बलियो तल / सावधानी" : sum <= -1.5 ? "तल तर्फ / सावधानी" : "मिसिएको — स्पष्ट छैन";
  const bullishGroups = groups.filter((g) => g.verdict === "bullish").map((g) => g.label_ne);
  const bearishGroups = groups.filter((g) => g.verdict === "bearish").map((g) => g.label_ne);
  const agreeing_ne = `सहमत: माथि ${bullishGroups.join(", ") || "—"} · तल ${bearishGroups.join(", ") || "—"}; इन्जिन संकेत एउटै समूह हो (दोहोरो गिन्ती छैन)।`;
  const last = bars[bars.length - 1];
  const holder_guidance_ne: SynthesisVerdict["holder_guidance_ne"] =
    engine.boState === "BREAKDOWN" || sum <= -3 ? "exit" : sum <= -1.5 ? "reduce" : sum >= 3 ? "hold" : sum >= 0 ? "tighten" : "tighten";

  const key_levels: SynthesisVerdict["key_levels"] = [];
  for (const b of orderflow.blocks.slice(-2)) key_levels.push({ label_ne: "अर्डर ब्लक", price: (b.low + b.high) / 2, source: "orderblock" });
  if (plan) {
    for (const k of plan.keyLevels.slice(0, 4)) key_levels.push({ label_ne: k.label, price: k.price, source: k.label.toLowerCase().includes("pivot") ? "pivot" : "engine" });
  }

  const distribution_start_ne = engine.boState === "BREAKDOWN" ? "वितरण सुरु भएको हुन सक्छ — ब्रेकडाउन देखियो।" : null;
  const early_turn_ne = changed.some((c) => /बढी|क्रस|BREAKOUT|CONFIRMED/.test(c)) ? "छिटो परिवर्तन देखियो — तलको “पछिल्लो १–३ दिन” हेर्नुहोस्।" : null;

  return {
    version: SYNTHESIS_VERSION,
    symbol,
    as_of: asOf,
    generated_at: Date.now(),
    changed_last_1_3d_ne: changed.slice(0, 5),
    phase_ne: trend.note_ne,
    early_turn_ne,
    distribution_start_ne,
    bias_tier_ne,
    holder_guidance_ne,
    key_levels,
    groups,
    agreeing_ne,
    scenario_ne: [
      "माथिको अवस्था: माथिल्लो मुख्य तह नाघेमा माथिको गति बन्न सक्छ।",
      "तलको अवस्था: तलको मुख्य तह भत्किएमा सावधानी बढाउनुहोस्।",
      "आधार अवस्था: मुख्य तहहरूबीच रहेमा कुर्नु नै ठीक हुन्छ।",
    ],
    watch_ne: plan?.watchTomorrow ?? ["अर्को बजार बन्दपछि फेरि हेर्नुहोस्।"],
    orderflow_note_ne: orderflow.note_ne,
    ms: Date.now() - t0,
  };
}

// Sector medians helper re-exported for the AI page layer (DB-computed).
export { sectorFundamentals };
