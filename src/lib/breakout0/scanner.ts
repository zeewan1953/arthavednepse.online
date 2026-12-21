// ─── Breakout0 stored scanner (Prompt 1.10 §B + §D) ─────────────────────────
// Precompute-after-EOD pattern, same as Level Trading / probability: run once,
// store the payload per symbol/day/strategy_version, serve lists from storage.
// The scanner NEVER imports AI Analysis. FAILED transition and the track
// record are written here when a shown breakout closes below its pivot within
// the failure window (checked on later stored bars).

import { getDailyBars, listStockSymbols, queryRows, runStatement } from "@/lib/charting/store";
import { cleanBars } from "@/lib/level-trading/dataQuality";
import { atr } from "@/lib/level-trading/indicators";
import { adjustedBars, type CorporateAction } from "@/lib/level-trading/adjust";
import type { Bar } from "@/lib/level-trading/types";
import { BREAKOUT0_CONFIG, BREAKOUT0_VERSION, type Breakout0Config } from "./config";
import {
  assessBreakout,
  confluenceZones,
  failedWithinWindow,
  latestImpulseLeg,
  pivotContext,
  retracementRatio,
  structureBreak,
  volumeCheck,
  type BreakoutAssessment,
  type ConfluenceZone,
  type FibLeg,
  type PivotContext,
  type StructureBreak,
} from "./structure";

export type BreakoutSignal = {
  symbol: string;
  name: string;
  sector: string | null;
  as_of: string;
  /** PRE_BREAKOUT (setup forming) · BREAKOUT (passed filter) · FAILED · BREAKDOWN */
  state: "PRE_BREAKOUT" | "BREAKOUT" | "FAILED" | "BREAKDOWN";
  grade: "A" | "B" | null;
  close: number;
  level: number | null;
  level_label_ne: string | null;
  fib: FibLeg | null;
  retracement_ratio: number | null;
  pivots: PivotContext;
  confluence: ConfluenceZone[];
  volume_factor: number | null;
  dry_up: boolean | null;
  assessment: BreakoutAssessment | null;
  structure: StructureBreak;
  outcome_5d: "sustained" | "failed" | "pending" | null;
  note_ne: string;
};

export type BreakoutOverview = {
  version: string;
  as_of: string | null;
  generated_at: number;
  ms: number;
  breakouts: BreakoutSignal[];
  breakdowns: BreakoutSignal[];
  failed: BreakoutSignal[];
  pre_breakouts: BreakoutSignal[];
  scanned: number;
  hidden_count: number;
  note_ne: string;
};

let ready = false;
async function ensureBreakoutTable(): Promise<void> {
  if (ready) return;
  await runStatement(
    `CREATE TABLE IF NOT EXISTS breakout0_signals (
       symbol TEXT NOT NULL,
       as_of TEXT NOT NULL,
       version TEXT NOT NULL,
       state TEXT NOT NULL,
       grade TEXT,
       payload TEXT NOT NULL,
       created_at INTEGER NOT NULL,
       PRIMARY KEY (symbol, as_of, version)
     )`,
  );
  ready = true;
}

async function saveSignals(signals: BreakoutSignal[], asOf: string): Promise<void> {
  await ensureBreakoutTable();
  await runStatement("DELETE FROM breakout0_signals WHERE as_of = ? AND version = ?", [asOf, BREAKOUT0_VERSION]);
  for (const s of signals) {
    await runStatement(
      "INSERT OR REPLACE INTO breakout0_signals (symbol, as_of, version, state, grade, payload, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [s.symbol, asOf, BREAKOUT0_VERSION, s.state, s.grade, JSON.stringify(s), Date.now()],
    );
  }
}

export async function loadBreakoutSignals(asOf: string): Promise<BreakoutSignal[] | null> {
  await ensureBreakoutTable();
  const rows = (await queryRows(
    "SELECT payload FROM breakout0_signals WHERE as_of = ? AND version = ? ORDER BY symbol",
    [asOf, BREAKOUT0_VERSION],
  )) as Array<{ payload: string }>;
  if (!rows.length) return null;
  return rows.map((r) => JSON.parse(r.payload) as BreakoutSignal);
}

export async function loadLatestBreakoutSignals(): Promise<{ asOf: string; signals: BreakoutSignal[] } | null> {
  await ensureBreakoutTable();
  const rows = (await queryRows(
    "SELECT as_of FROM breakout0_signals WHERE version = ? ORDER BY as_of DESC LIMIT 1",
    [BREAKOUT0_VERSION],
  )) as Array<{ as_of: string }>;
  if (!rows.length) return null;
  const signals = await loadBreakoutSignals(rows[0].as_of);
  return signals ? { asOf: rows[0].as_of, signals } : null;
}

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

/** Pure per-symbol assessment (also unit-tested). `bars` ends at the decision day. */
export function assessSymbol(
  meta: { symbol: string; name: string; sector: string | null },
  bars: Bar[],
  ctx: { breadthAdvanceShare: number | null; falseBreakRateShrunk: number | null; cfg?: Breakout0Config },
): BreakoutSignal | null {
  const cfg = ctx.cfg ?? BREAKOUT0_CONFIG;
  if (bars.length < 60) return null;
  const last = bars[bars.length - 1];
  const a = atr(bars, 14);
  const fib = latestImpulseLeg(bars, cfg);
  const pivots = pivotContext(bars, cfg);
  const vol = volumeCheck(bars, cfg);
  const structure = structureBreak(bars, cfg);

  const levels: Array<{ family: "pivot" | "fib" | "swing" | "base"; label: string; price: number }> = [];
  if (pivots.weeklyClassic) {
    levels.push({ family: "pivot", label: "Weekly PP", price: pivots.weeklyClassic.PP });
    levels.push({ family: "pivot", label: "Weekly R1", price: pivots.weeklyClassic.R1 });
    levels.push({ family: "pivot", label: "Weekly S1", price: pivots.weeklyClassic.S1 });
  }
  if (pivots.monthlyClassic) levels.push({ family: "pivot", label: "Monthly PP", price: pivots.monthlyClassic.PP });
  if (fib) {
    for (const [k, v] of Object.entries(fib.retracements)) levels.push({ family: "fib", label: `Fib ${k}`, price: v });
    levels.push({ family: "fib", label: "Golden pocket mid", price: (fib.goldenPocket.low + fib.goldenPocket.high) / 2 });
    levels.push({ family: "swing", label: "Swing high", price: fib.high });
    levels.push({ family: "swing", label: "Swing low", price: fib.low });
  }
  const recentHigh = Math.max(...bars.slice(-cfg.base.lookbackBars - 1, -1).map((b) => b.high));
  levels.push({ family: "base", label: "Base high", price: recentHigh });
  const confluence = confluenceZones(levels, a, cfg);

  const overhead = a !== null && confluence.some((z) => z.price > last.close && z.price - last.close <= cfg.filter.overheadConfluenceAtr * a);

  // FAILED transition needs bars AFTER a breakout; the scanner stores the
  // breakout on its day and the next EOD run (with later bars) marks it FAILED
  // via this same function evaluated on stored history — see failedWithinWindow
  // in the backfill/calibration path. Here we only assess today's structure.

  if (structure.kind === "BREAKDOWN") {
    return {
      symbol: meta.symbol, name: meta.name, sector: meta.sector, as_of: last.date,
      state: "BREAKDOWN", grade: null, close: last.close, level: structure.level, level_label_ne: structure.levelLabel,
      fib, retracement_ratio: fib ? retracementRatio(fib, last.close) : null, pivots, confluence,
      volume_factor: vol.factor, dry_up: vol.dryUp, assessment: null, structure,
      outcome_5d: null,
      note_ne: structure.note_ne + (structure.rangeLowBroken ? " प्रमुख पूर्व दायरा न्यून पनि भत्कियो — वितरण प्रमाण।" : ""),
    };
  }

  if (structure.kind === "BREAKOUT" && structure.level !== null) {
    const assessment = assessBreakout({
      bars,
      level: structure.level,
      pivotPP: pivots.weeklyClassic?.PP ?? null,
      confluence,
      overheadConfluenceWithinAtr: overhead,
      breadthAdvanceShare: ctx.breadthAdvanceShare,
      falseBreakRateShrunk: ctx.falseBreakRateShrunk,
      cfg,
    });
    if (!assessment.visible) {
      return {
        symbol: meta.symbol, name: meta.name, sector: meta.sector, as_of: last.date,
        state: "PRE_BREAKOUT", grade: null, close: last.close, level: structure.level, level_label_ne: structure.levelLabel,
        fib, retracement_ratio: fib ? retracementRatio(fib, last.close) : null, pivots, confluence,
        volume_factor: vol.factor, dry_up: vol.dryUp, assessment, structure, outcome_5d: null,
        note_ne: "ब्रेकआउट फिल्टरले लुकायो (HIDDEN): " + assessment.note_ne,
      };
    }
    return {
      symbol: meta.symbol, name: meta.name, sector: meta.sector, as_of: last.date,
      state: "BREAKOUT", grade: assessment.grade === "A" ? "A" : "B", close: last.close, level: structure.level, level_label_ne: structure.levelLabel,
      fib, retracement_ratio: fib ? retracementRatio(fib, last.close) : null, pivots, confluence,
      volume_factor: vol.factor, dry_up: vol.dryUp, assessment, structure, outcome_5d: "pending",
      note_ne: assessment.note_ne,
    };
  }

  // PRE_BREAKOUT: close just under the level with a tight base / fib hold.
  const ratio = fib ? retracementRatio(fib, last.close) : null;
  const nearLevel = structure.level === null && last.close >= recentHigh * 0.98;
  if (nearLevel || (ratio !== null && ratio >= cfg.fib.holdQualityMin && ratio <= 0.65)) {
    return {
      symbol: meta.symbol, name: meta.name, sector: meta.sector, as_of: last.date,
      state: "PRE_BREAKOUT", grade: null, close: last.close, level: recentHigh, level_label_ne: "आधार उच्च",
      fib, retracement_ratio: ratio, pivots, confluence, volume_factor: vol.factor, dry_up: vol.dryUp,
      assessment: null, structure, outcome_5d: null,
      note_ne: "ब्रेकआउट बन्ने तयारी: स्तर नजिक, अझै पुष्टि भएको छैन।",
    };
  }
  return null;
}

let memCache: { asOf: string; at: number; overview: BreakoutOverview } | null = null;
const CACHE_MS = 10 * 60 * 1000;

export async function runBreakoutScan(opts: { force?: boolean } = {}): Promise<BreakoutOverview> {
  const started = Date.now();
  const idxRows = await getDailyBars("NEPSE INDEX", 0, 0, 900).catch(() => []);
  const indexBars = cleanBars(toBars(idxRows));
  const asOf = indexBars.at(-1)?.date ?? new Date().toISOString().slice(0, 10);
  if (!opts.force && memCache && memCache.asOf === asOf && Date.now() - memCache.at < CACHE_MS) return memCache.overview;

  let actions = new Map<string, CorporateAction[]>();
  try {
    const rows = (await queryRows(
      "SELECT symbol, action, ratio_pct AS bonus_pct, cash_per_share, ex_date AS book_closure_date FROM corporate_actions ORDER BY symbol, ex_date",
    )) as CorporateAction[];
    for (const r of rows) {
      if (!actions.has(r.symbol)) actions.set(r.symbol, []);
      actions.get(r.symbol)!.push(r);
    }
  } catch {
    actions = new Map();
  }

  const symbols = await listStockSymbols();
  const signals: BreakoutSignal[] = [];
  let scanned = 0;
  let hidden = 0;
  // Breadth from the same day's real closes (advances / total with data).
  let advances = 0;
  let total = 0;
  const perSymbol: Array<{ meta: { symbol: string; name: string; sector: string | null }; bars: Bar[] }> = [];

  for (const s of symbols) {
    const rows = await getDailyBars(s.symbol, 0, 0, 8000).catch(() => []);
    const bars = cleanBars(toBars(rows)).filter((b) => b.date <= asOf);
    if (bars.length < 2) continue;
    const prev = bars[bars.length - 2].close;
    const lastC = bars[bars.length - 1].close;
    if (lastC > prev) advances++;
    total++;
    const adjusted = adjustedBars(bars, actions.get(s.symbol) ?? []).bars;
    perSymbol.push({ meta: s, bars: adjusted });
  }
  const breadth = total ? advances / total : null;

  for (const { meta, bars } of perSymbol) {
    scanned++;
    const sig = assessSymbol(meta, bars, { breadthAdvanceShare: breadth, falseBreakRateShrunk: null });
    if (!sig) continue;
    if (sig.state === "PRE_BREAKOUT" && sig.assessment?.grade === "HIDDEN") hidden++;
    signals.push(sig);
  }

  // FAILED transition: a BREAKOUT stored on an earlier day whose pivot was
  // closed back below within the failure window, using bars up to today.
  const failed: BreakoutSignal[] = [];
  try {
    const prevRows = (await queryRows(
      "SELECT symbol, as_of, payload FROM breakout0_signals WHERE version = ? AND state = 'BREAKOUT' AND as_of < ? ORDER BY as_of DESC",
      [BREAKOUT0_VERSION, asOf],
    )) as Array<{ symbol: string; as_of: string; payload: string }>;
    const seen = new Set<string>();
    for (const r of prevRows) {
      if (seen.has(r.symbol)) continue;
      seen.add(r.symbol);
      const prevSig = JSON.parse(r.payload) as BreakoutSignal;
      const pp = prevSig.pivots.weeklyClassic?.PP;
      if (pp === undefined || pp === null) continue;
      const mine = perSymbol.find((p) => p.meta.symbol === r.symbol);
      if (!mine) continue;
      const after = mine.bars.filter((b) => b.date > r.as_of);
      if (failedWithinWindow(prevSig.close, pp, after)) {
        failed.push({ ...prevSig, state: "FAILED", outcome_5d: "failed", note_ne: "PIVOT तल बन्द भएर FAILED मा सारियो — सक्रिय सूचीबाट हटाइयो, ट्र्याक रेकर्डमा गनियो।" });
      }
    }
  } catch {
    /* no prior signals yet */
  }

  const overview: BreakoutOverview = {
    version: BREAKOUT0_VERSION,
    as_of: asOf,
    generated_at: Date.now(),
    ms: Date.now() - started,
    breakouts: signals.filter((s) => s.state === "BREAKOUT"),
    breakdowns: signals.filter((s) => s.state === "BREAKDOWN"),
    failed,
    pre_breakouts: signals.filter((s) => s.state === "PRE_BREAKOUT"),
    scanned,
    hidden_count: hidden,
    note_ne: "यो फिल्टर गलत ब्रेक घटाउँछ तर पूर्ण रूपमा हटाउन सक्दैन। पछिल्ला दिनमा पिभोट तल बन्द भएका ब्रेकआउट FAILED मा सारिन्छन्।",
  };
  await saveSignals([...signals, ...failed], asOf).catch(() => null);
  memCache = { asOf, at: Date.now(), overview };
  return overview;
}

export async function getBreakoutOverview(opts: { force?: boolean } = {}): Promise<BreakoutOverview> {
  if (!opts.force) {
    const stored = await loadLatestBreakoutSignals().catch(() => null);
    if (stored) {
      const t0 = Date.now();
      return {
        version: BREAKOUT0_VERSION,
        as_of: stored.asOf,
        generated_at: Date.now(),
        ms: Date.now() - t0,
        breakouts: stored.signals.filter((s) => s.state === "BREAKOUT"),
        breakdowns: stored.signals.filter((s) => s.state === "BREAKDOWN"),
        failed: stored.signals.filter((s) => s.state === "FAILED"),
        pre_breakouts: stored.signals.filter((s) => s.state === "PRE_BREAKOUT"),
        scanned: stored.signals.length,
        hidden_count: 0,
        note_ne: "यो फिल्टर गलत ब्रेक घटाउँछ तर पूर्ण रूपमा हटाउन सक्दैन।",
      };
    }
  }
  return runBreakoutScan(opts);
}
