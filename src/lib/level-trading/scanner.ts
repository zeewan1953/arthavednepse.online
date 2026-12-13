// ─── Level Trading scanner ──────────────────────────────────────────────────
// Runs after the end-of-day update. Deterministic and idempotent: the same
// stored data for the same trading day always yields the same picks, and a
// re-run replaces that day's result instead of adding another one.

import { getDailyBars, listStockSymbols, queryRows } from "@/lib/charting/store";
import { STRATEGY_CONFIG, type StrategyConfig } from "./config";
import { assessDataQuality, cleanBars } from "./dataQuality";
import { returnPct } from "./indicators";
import { abstainReason, assemblePick, evaluateCore, regimeOf } from "./rules";
import { pickEvidence } from "./backtest";
import { adjustedBars, type CorporateAction } from "./adjust";
import { fundamentalView } from "./fundamentals";
import { forwardStats, loadScan, saveScan } from "./picksStore";
import { readSavedReport } from "./report";
import { addActualTradingDays } from "./calendarData";
import type { Bar, LevelPick, ScanResult } from "./types";

type Candidate = {
  symbol: string;
  name: string;
  sector: string | null;
  bars: Bar[];
  qualityPct: number;
  retShort: number | null;
  retLong: number | null;
};

/** Full stored lifetime is loaded for each stock (oldest bar is 1997). */
const MAX_HISTORY_BARS = 8000;

const CACHE_MS = 10 * 60 * 1000;
let memCache: { key: string; at: number; result: ScanResult } | null = null;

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

/** Rule order for the skip list: closest to a signal first, data gaps last. */
function orderedSkipped(list: ScanResult["skipped"]): ScanResult["skipped"] {
  const rank: Record<string, number> = { R5: 0, R4: 1, R6: 2, R3: 3, R1: 4, R8: 5, R2: 6 };
  return [...list].sort((a, b) => {
    const d = (rank[a.rule] ?? 9) - (rank[b.rule] ?? 9);
    return d !== 0 ? d : a.symbol.localeCompare(b.symbol);
  });
}

function medianOf(values: number[]): number | null {
  const v = values.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

/** Deterministic short evidence id (no randomness, same input → same id). */
function evidenceId(symbol: string, date: string): string {
  let h = 0;
  const s = `${STRATEGY_CONFIG.version}:${symbol}:${date}`;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return `${symbol}-${date}-${(h >>> 0).toString(16)}`;
}

export type ScanOptions = {
  /** Scan for this ISO date. Default: the newest stored session. */
  asOf?: string;
  /** Ignore the in-memory cache (a forced re-run still replaces the day row). */
  force?: boolean;
  cfg?: StrategyConfig;
};

async function corporateActions(): Promise<Map<string, CorporateAction[]>> {
  const map = new Map<string, CorporateAction[]>();
  try {
    const rows = (await queryRows(
      "SELECT symbol, action, ratio_pct AS bonus_pct, cash_per_share, ex_date AS book_closure_date FROM corporate_actions ORDER BY symbol, ex_date",
    )) as CorporateAction[];
    for (const r of rows) {
      if (!map.has(r.symbol)) map.set(r.symbol, []);
      map.get(r.symbol)!.push(r);
    }
  } catch {
    /* table missing → no adjustment, flagged in the report */
  }
  return map;
}

export async function runScan(opts: ScanOptions = {}): Promise<ScanResult> {
  const cfg = opts.cfg ?? STRATEGY_CONFIG;
  const actions = await corporateActions();

  // ── Data: index first, then every listed stock ──
  const idxRows = await getDailyBars("NEPSE INDEX", 0, 0, 900).catch(() => []);
  const indexBars = cleanBars(toBars(idxRows));
  const asOf = opts.asOf ?? indexBars.at(-1)?.date ?? new Date().toISOString().slice(0, 10);
  const key = `${cfg.version}:${asOf}`;
  if (!opts.force && memCache && memCache.key === key && Date.now() - memCache.at < CACHE_MS) return memCache.result;

  const regime = regimeOf(indexBars.filter((b) => b.date <= asOf), cfg);
  const idxUpto = indexBars.filter((b) => b.date <= asOf);
  const idxCloses = idxUpto.map((b) => b.close);
  const indexReturn = {
    short: returnPct(idxCloses, cfg.leader.returnShortDays),
    long: returnPct(idxCloses, cfg.leader.returnLongDays),
  };

  const symbols = await listStockSymbols();
  const candidates: Candidate[] = [];
  const skipped: ScanResult["skipped"] = [];
  let scanned = 0;

  for (const s of symbols) {
    scanned++;
    const rows = await getDailyBars(s.symbol, 0, 0, MAX_HISTORY_BARS).catch(() => []);
    const bars = cleanBars(toBars(rows)).filter((b) => b.date <= asOf);
    const quality = assessDataQuality(bars, cfg.universe.minHistoryDays);
    if (!quality.ok) {
      skipped.push({ symbol: s.symbol, rule: "R2", reason_ne: `अपर्याप्त वा अविश्वसनीय तथ्याङ्क — ${quality.note}` });
      continue;
    }
    // Indicators use the bonus/right-adjusted series. The newest price stays
    // the real traded price, so every zone is in today's price scale.
    const adjusted = adjustedBars(bars, actions.get(s.symbol) ?? []).bars;
    const closes = adjusted.map((b) => b.close);
    candidates.push({
      symbol: s.symbol,
      name: s.name,
      sector: s.sector,
      bars: adjusted,
      qualityPct: quality.completenessPct,
      retShort: returnPct(closes, cfg.leader.returnShortDays),
      retLong: returnPct(closes, cfg.leader.returnLongDays),
    });
  }

  // Sector medians from real returns only (same scan date, no future bars).
  const sectorReturns = new Map<string, { short: number[]; long: number[] }>();
  for (const c of candidates) {
    if (!c.sector) continue;
    if (!sectorReturns.has(c.sector)) sectorReturns.set(c.sector, { short: [], long: [] });
    const bucket = sectorReturns.get(c.sector)!;
    if (c.retShort !== null) bucket.short.push(c.retShort);
    if (c.retLong !== null) bucket.long.push(c.retLong);
  }

  // ── Evaluate R1–R8 for every candidate ──
  const passed: LevelPick[] = [];
  const watchList: ScanResult["watch"] = [];
  // R5 transparency: how many candidates survive each variation today.
  const r5Counts = { min3: 0, min4: 0, min5: 0, current: 0 };
  if (!regime.pass) {
    for (const c of candidates) skipped.push({ symbol: c.symbol, rule: "R1", reason_ne: "बजारको अवस्था अनुकूल छैन — आज कुनै राम्रो सेटअप छैन।" });
  } else {
    for (const c of candidates) {
      const sector = c.sector ? sectorReturns.get(c.sector)! : { short: [], long: [] };
      // Fundamentals: own EPS/PE/PBV/ROE vs the sector median from our DB.
      const fv = await fundamentalView(c.symbol, c.sector).catch(() => null);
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

      let core;
      try {
        core = evaluateCore({
          bars: c.bars,
          indexBars: idxUpto,
          sectorReturns: sector,
          indexReturn,
          fundamentals,
          events: { bookClosureDate: null, seriousNegativeNews: null, newsAvailable: false },
          asOf,
          cfg,
        });
      } catch {
        skipped.push({ symbol: c.symbol, rule: "R2", reason_ne: "तथ्याङ्क जाँचमा समस्या — छोडियो।" });
        continue;
      }

      // Count each R5 variation for the transparency report (R1–R4 and R6
      // must pass; only the confirmation rule changes).
      const hardPass = ["R2", "R3", "R4", "R6"].every((id) => core.rules.find((r) => r.rule === id)?.pass);
      if (hardPass) {
        if (core.positiveGroups >= 3) r5Counts.min3++;
        if (core.positiveGroups >= 4) r5Counts.min4++;
        if (core.positiveGroups >= 5) r5Counts.min5++;
        const available = core.groups.filter((g) => g.available).length;
        if (available >= 4 && core.positiveGroups >= 4) r5Counts.current++;
      }

      const reason = abstainReason(core, regime, cfg);
      if (reason) {
        // Prompt 1.10 §A: WATCH = exactly 2/3 confirm conditions with the
        // missing trigger named. Recorded additively; the skip row is unchanged.
        if (core.confirmStage.stage === "WATCH") {
          watchList.push({ symbol: c.symbol, stage: core.confirmStage, reason_ne: core.confirmStage.note_ne });
        }
        skipped.push({ symbol: c.symbol, rule: reason.rule, reason_ne: reason.reason_ne });
        continue;
      }

      const backtest = pickEvidence(c.symbol, c.bars, idxUpto, cfg);
      const enough = backtest.trades >= cfg.abstain.minBacktestSamples;
      const pick = assemblePick({
        symbol: c.symbol,
        name: c.name,
        sector: c.sector,
        core,
        regime,
        cfg,
        asOf,
        validUntil: await addActualTradingDays(asOf, cfg.entry.zoneValidityDays),
        generatedAt: Date.now(),
        evidenceId: evidenceId(c.symbol, asOf),
        status: "experimental",
        backtest,
        confidence: enough
          ? { pct: backtest.winRatePct, note_ne: `विगतका ${backtest.trades} वटा नमुनामा नापिएको जित्ने दर।` }
          : { pct: null, note_ne: "जाँच भएको छैन — पर्याप्त विगतका नमुना छैनन्।" },
      });
      passed.push(pick);
    }
  }

  // ── R8 / portfolio: max 4 picks, max 2 per sector, best first ──
  const gradeRank = { A: 0, B: 1, C: 2 } as const;
  const ordered = [...passed].sort((a, b) => {
    const g = gradeRank[a.grade] - gradeRank[b.grade];
    if (g !== 0) return g;
    return (b.reward_risk ?? 0) - (a.reward_risk ?? 0);
  });
  const perSector = new Map<string, number>();
  const picks: LevelPick[] = [];
  for (const p of ordered) {
    if (picks.length >= cfg.risk.maxOpenPositions) {
      skipped.push({ symbol: p.symbol, rule: "R8", reason_ne: `आजका लागि ${cfg.risk.maxOpenPositions} भन्दा बढी सिफारिस राखिँदैन।` });
      continue;
    }
    const sec = p.sector ?? "अज्ञात";
    const used = perSector.get(sec) ?? 0;
    if (used >= cfg.risk.maxPerSector) {
      skipped.push({ symbol: p.symbol, rule: "R8", reason_ne: `${sec} क्षेत्रका लागि ${cfg.risk.maxPerSector} भन्दा बढी सिफारिस राखिँदैन।` });
      continue;
    }
    perSector.set(sec, used + 1);
    picks.push(p);
  }

  // ── Status: experimental until forward results meet the criteria ──
  const fwd = await forwardStats(cfg.version).catch(() => ({ closed: 0, wins: 0, hitRatePct: null }));
  const verified = fwd.closed >= cfg.status.verifiedNeedsForwardTrades && (fwd.hitRatePct ?? 0) >= cfg.status.verifiedNeedsHitRatePct;
  for (const p of picks) p.status = verified ? "verified" : "experimental";

  const report = readSavedReport();
  const result: ScanResult = {
    scan_date: asOf,
    generated_at: Date.now(),
    strategy_version: cfg.version,
    regime: {
      name: regime.name,
      index_close: regime.close,
      sma50: regime.sma50,
      sma200: regime.sma200,
      sma200_rising: regime.sma200Rising,
      pass: regime.pass,
      note_ne: regime.note_ne,
    },
    picks,
    watch: watchList,
    stage_counts: {
      confirmed: picks.filter((p) => p.confirm_stage?.stage === "CONFIRMED").length,
      early: picks.filter((p) => p.confirm_stage?.stage === "EARLY").length,
      watch: watchList.length,
    },
    // Keep the informative rows when the list is long: stocks closest to a
    // signal first, pure data gaps last. The cap only bounds the payload.
    skipped: orderedSkipped(skipped).slice(0, 1000),
    scanned,
    data_note_ne: `${candidates.length} शेयरसँग पर्याप्त वास्तविक दैनिक तथ्याङ्क भयो; ${picks.length} सिफारिस बने।`,
    backtest_summary: report
      ? {
          trades: report.stats.trades,
          winRatePct: report.stats.winRatePct,
          expectancyPct: report.stats.expectancyPct,
          maxDrawdownPct: report.stats.maxDrawdownPct,
          benchmark_note_ne:
            report.benchmarks.buy_and_hold_pct !== null
              ? `त्यही अवधिमा सबै शेयर समान रूपमा किनेर राख्दा ${report.benchmarks.buy_and_hold_pct.toFixed(2)}% र सूचकाङ्क ${report.benchmarks.index_hold_pct?.toFixed(2) ?? "—"}% हुन्थ्यो।`
              : "तुलनाका लागि पर्याप्त तथ्याङ्क छैन।",
          negative: report.sample?.status === "validated_negative",
          status: report.sample?.status ?? "insufficient",
          label_ne: report.sample?.label_ne ?? "नमुना अपर्याप्त — यो नतिजा प्रमाण मानिँदैन।",
        }
      : null,
    r5_variants: [
      { variant: "कम्तीमा ३ सकारात्मक", picks: r5Counts.min3 },
      { variant: "कम्तीमा ४ सकारात्मक", picks: r5Counts.min4 },
      { variant: "सबै ५ सकारात्मक", picks: r5Counts.min5 },
      { variant: "उपलब्ध ४ र ४ सकारात्मक (हालको नियम)", picks: r5Counts.current },
    ],
  };

  // Store the day (idempotent) and keep a short memory cache.
  await saveScan(result).catch(() => null);
  memCache = { key, at: Date.now(), result };
  return result;
}

/** Read the stored scan for a day, or run the scanner when it is missing. */
export async function getScan(opts: { asOf?: string; force?: boolean; cfg?: StrategyConfig } = {}): Promise<ScanResult> {
  const cfg = opts.cfg ?? STRATEGY_CONFIG;
  if (!opts.force) {
    if (opts.asOf) {
      const stored = await loadScan(opts.asOf, cfg.version).catch(() => null);
      if (stored) return stored;
    }
  }
  return runScan(opts);
}

export { medianOf };
