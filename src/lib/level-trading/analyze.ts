// ─── Full single-symbol analysis for the search box ─────────────────────────
// The search bar can open any stock, not only today's picks. This returns the
// same rulebook evaluation (R1–R8) plus the chart bars, so the detail page is
// identical for a pick and a manually searched stock.

import { getDailyBars, findSymbol, listStockSymbols, queryRows } from "@/lib/charting/store";
import { STRATEGY_CONFIG, type StrategyConfig } from "./config";
import { assessDataQuality, cleanBars } from "./dataQuality";
import { returnPct } from "./indicators";
import { abstainReason, assemblePick, evaluateConfirmStage, evaluateCore, regimeOf, type Group } from "./rules";
import { pickEvidence } from "./backtest";
import { adjustedBars, type CorporateAction } from "./adjust";
import { fundamentalView } from "./fundamentals";
import { addActualTradingDays } from "./calendarData";
import { historyInfo, type HistoryInfo } from "./history";
import { loadLatestPicksForSymbol } from "./picksStore";
import type { Bar, LevelPick, RuleEvidence } from "./types";

export type SymbolAnalysis = {
  symbol: string;
  name: string;
  sector: string | null;
  as_of: string | null;
  quality: { pct: number; ok: boolean; bars: number; note: string };
  pick: LevelPick | null;
  rules: RuleEvidence[];
  abstain_reason_ne: string | null;
  bars: Bar[];
  generated_at: number;
  strategy_version: string;
  /** How much real history the analysis used, and how deep it is. */
  history: HistoryInfo;
  /** R5 groups with their real availability — additive, read-only output. */
  confirm_groups?: Group[];
  /** Prompt 1.10 §A stage evidence (cross date/days, Supertrend, OBV) — additive. */
  confirm_stage?: import("./types").ConfirmEvidence;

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

export async function analyzeSymbol(rawSymbol: string, cfg: StrategyConfig = STRATEGY_CONFIG): Promise<SymbolAnalysis> {
  const symbol = decodeURIComponent(rawSymbol).trim().toUpperCase();
  const info = await findSymbol(symbol).catch(() => null);
  const idxRows = await getDailyBars("NEPSE INDEX", 0, 0, 900).catch(() => []);
  const indexBarsAll = cleanBars(toBars(idxRows));
  const asOf = indexBarsAll.at(-1)?.date ?? new Date().toISOString().slice(0, 10);
  const indexBars = indexBarsAll.filter((b) => b.date <= asOf);

  // Full stored lifetime, not a fixed window: the engine looks at all of it.
  const rows = await getDailyBars(symbol, 0, 0, 8000).catch(() => []);
  const rawBars = cleanBars(toBars(rows)).filter((b) => b.date <= asOf);
  const quality = assessDataQuality(rawBars, cfg.universe.minHistoryDays);
  // Bonus/right adjusted series for indicators; today's price is unchanged.
  let actions: CorporateAction[] = [];
  try {
    actions = (await queryRows(
      "SELECT symbol, action, ratio_pct AS bonus_pct, cash_per_share, ex_date AS book_closure_date FROM corporate_actions WHERE symbol = ? ORDER BY ex_date",
      [symbol],
    )) as CorporateAction[];
  } catch {
    actions = [];
  }
  const bars = adjustedBars(rawBars, actions).bars;
  const base: SymbolAnalysis = {
    symbol,
    name: info?.name ?? symbol,
    sector: info?.sector ?? null,
    as_of: bars.at(-1)?.date ?? null,
    quality: { pct: quality.completenessPct, ok: quality.ok, bars: quality.bars, note: quality.note },
    pick: null,
    rules: [],
    abstain_reason_ne: null,
    bars: bars.slice(-160),
    generated_at: Date.now(),
    strategy_version: cfg.version,
    history: historyInfo(bars, cfg.universe.minHistoryDays),
  };
  if (!quality.ok || bars.length < cfg.universe.minHistoryDays) {
    base.abstain_reason_ne = `अपर्याप्त तथ्याङ्क — ${quality.note}`;
    return base;
  }

  // Real sector medians from peer returns up to the same date.
  const sector = info?.sector ?? null;
  let sectorReturns = { short: [] as number[], long: [] as number[] };
  if (sector) {
    const peers = (await listStockSymbols()).filter((s) => s.sector === sector && s.symbol !== symbol).slice(0, 60);
    const shortR: number[] = [];
    const longR: number[] = [];
    for (const p of peers) {
      const pr = await getDailyBars(p.symbol, 0, 0, 300).catch(() => []);
      const pb = cleanBars(toBars(pr)).filter((b) => b.date <= asOf);
      if (pb.length < cfg.leader.returnLongDays + 1) continue;
      const cl = pb.map((b) => b.close);
      const s = returnPct(cl, cfg.leader.returnShortDays);
      const l = returnPct(cl, cfg.leader.returnLongDays);
      if (s !== null) shortR.push(s);
      if (l !== null) longR.push(l);
    }
    sectorReturns = { short: shortR, long: longR };
  }

  const idxCloses = indexBars.map((b) => b.close);
  const indexReturn = {
    short: returnPct(idxCloses, cfg.leader.returnShortDays),
    long: returnPct(idxCloses, cfg.leader.returnLongDays),
  };

  const fv = await fundamentalView(symbol, sector).catch(() => null);
  const fundamentals = fv
    ? {
        eps: fv.own.eps,
        pe: fv.own.pe,
        roe: fv.own.roe,
        pbv: fv.own.pbv,
        sectorPe: fv.sector?.pe ?? null,
        available: fv.available,
        positive: fv.positive,
        detail: fv.detail,
        detail_ne: fv.detail_ne,
      }
    : null;

  const regime = regimeOf(indexBars, cfg);
  const core = evaluateCore({
    bars,
    indexBars,
    sectorReturns,
    indexReturn,
    fundamentals,
    events: { bookClosureDate: null, seriousNegativeNews: null, newsAvailable: false },
    asOf,
    cfg,
  });
  base.rules = core.rules;
  base.confirm_groups = core.groups;
  // §A Stage-2 evidence (additive). Trigger matters only for the WATCH tie-in.
  try {
    base.confirm_stage = evaluateConfirmStage(bars, core.trigger !== null, cfg);
  } catch {
    base.confirm_stage = undefined;
  }

  const reason = abstainReason(core, regime, cfg);
  if (reason) {
    base.abstain_reason_ne = reason.reason_ne;
    return base;
  }

  // Prefer the pick stored by the daily scan (same evidence id), else build one.
  const stored = await loadLatestPicksForSymbol(symbol, cfg.version).catch(() => null);
  if (stored && stored.scan_date === asOf) {
    base.pick = stored;
    base.rules = stored.evidence.rules;
    return base;
  }

  const backtest = pickEvidence(symbol, bars, indexBars, cfg);
  const enough = backtest.trades >= cfg.abstain.minBacktestSamples;
  base.pick = assemblePick({
    symbol,
    name: base.name,
    sector,
    core,
    regime,
    cfg,
    asOf,
    validUntil: await addActualTradingDays(asOf, cfg.entry.zoneValidityDays),
    generatedAt: Date.now(),
    evidenceId: stored?.evidence_snapshot_id ?? `${symbol}-${asOf}-live`,
    status: "experimental",
    backtest,
    confidence: enough
      ? { pct: backtest.winRatePct, note_ne: `विगतका ${backtest.trades} वटा नमुनामा नापिएको जित्ने दर।` }
      : { pct: null, note_ne: "जाँच भएको छैन — पर्याप्त विगतका नमुना छैनन्।" },
  });
  base.rules = base.pick.evidence.rules;
  return base;
}
