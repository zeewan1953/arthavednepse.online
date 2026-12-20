import type { Bar, RankedPick, ScanConfig, ScoreBreakdown, SetupDetection, UniverseResult } from "./types";
import { DEFAULT_CONFIG } from "./types";
import { universeFilter, type UniverseMeta } from "./universe";
import { computeIndicators, assignRsPercentiles } from "./indicators";
import { classifyRegime } from "./regime";
import { detectSetups } from "./setups";
import { scoreSymbol } from "./scoring";
import { selectTop20, type RankCandidate } from "./ranking";

export type SymbolInput = {
  symbol: string;
  sector: string;
  bars: Bar[];
  meta: UniverseMeta;
};

export type ScanOutput = {
  runId: string;
  timestamp: number;
  universeSize: number;
  excluded: { symbol: string; reasons: string[] }[];
  regime: ReturnType<typeof classifyRegime>;
  allScores: { symbol: string; sector: string; total: number; setup: string | null }[];
  top20: RankedPick[];
};

export function runScan(symbols: SymbolInput[], indexBars: Bar[], cfg: ScanConfig = DEFAULT_CONFIG): ScanOutput {
  const runId = `scan-${Date.now()}`;
  const excluded: { symbol: string; reasons: string[] }[] = [];
  const passing: SymbolInput[] = [];
  for (const s of symbols) {
    const r: UniverseResult = universeFilter(s.symbol, s.bars, s.meta);
    if (!r.pass) excluded.push({ symbol: s.symbol, reasons: r.reasons });
    else passing.push(s);
  }

  // indicators
  const snaps = passing.map((s) => ({ symbol: s.symbol, sector: s.sector, bars: s.bars, ind: computeIndicators(s.bars, indexBars) }));
  assignRsPercentiles(snaps.map((x) => ({ symbol: x.symbol, snap: x.ind })));

  const regime = classifyRegime(indexBars, passing.map((s) => s.bars));

  const candidates: RankCandidate[] = [];
  const allScores: ScanOutput["allScores"] = [];

  for (const s of snaps) {
    const symInput = passing.find((p) => p.symbol === s.symbol)!;
    const setups = detectSetups(s.bars, s.ind);
    const primary = setups.primary;
    const primaryDet = setups.detections.find((d) => d.name === primary) ?? setups.detections[0];
    const turnoverMedian = symInput.meta.minTurnover; // placeholder; real median computed in universe; keep
    // compute turnover median from bars
    const last30 = symInput.bars.slice(-30);
    const tos = last30.map((b) => b.turnover ?? b.c * b.v).sort((a, b) => a - b);
    const medTurnover = tos.length ? tos[Math.floor(tos.length / 2)] : 0;

    const sb: ScoreBreakdown = scoreSymbol({
      bars: s.bars,
      ind: s.ind,
      setup: primaryDet,
      turnover30dMedian: medTurnover,
      regime: regime.type,
    });
    allScores.push({ symbol: s.symbol, sector: s.sector, total: sb.total, setup: primary });

    if (!primary) continue;
    if (sb.total < cfg.MIN_SCORE) continue;
    if (regime.type === "BEAR") continue;

    const atr = s.ind.atr14;
    const entry = primaryDet.triggerPrice;
    const invalidation = primaryDet.invalidationPrice;
    const riskPerShare = Math.max(entry - invalidation, atr * cfg.STOP_ATR_MULT * 0.5);
    let stop = Math.min(invalidation - 0.25 * atr, entry - cfg.STOP_ATR_MULT * atr);
    const stopDistPct = entry > 0 ? ((entry - stop) / entry) * 100 : 0;
    if (stopDistPct > cfg.MAX_STOP_PCT) stop = entry * (1 - cfg.MAX_STOP_PCT / 100);
    if (stopDistPct < cfg.MIN_STOP_PCT) continue;
    const R = entry - stop;
    const target1 = entry + cfg.T1_R * R;
    const target2 = entry + cfg.T2_R * R;

    const secondary = setups.detections.filter((d) => d.detected && d.name !== primary).map((d) => d.name as RankedPick["setup"]);

    candidates.push({
      symbol: s.symbol,
      sector: s.sector,
      score: sb,
      setup: primary as RankedPick["setup"],
      secondarySetups: secondary,
      triggerPrice: entry,
      invalidationPrice: invalidation,
      rsPercentile: s.ind.rsPercentile,
      turnover30dMedian: medTurnover,
      stopPrice: stop,
      target1,
      target2,
      reasons: primaryDet.reasons,
    });
  }

  const top = selectTop20(candidates, cfg.MAX_PER_SECTOR, cfg.MIN_SCORE);

  const top20: RankedPick[] = top.map((c) => ({
    symbol: c.symbol,
    sector: c.sector,
    score: c.score,
    setup: c.setup,
    secondarySetups: c.secondarySetups,
    triggerPrice: c.triggerPrice,
    invalidationPrice: c.invalidationPrice,
    stopPrice: c.stopPrice,
    target1: c.target1,
    target2: c.target2,
    reasons: c.reasons,
  }));

  return {
    runId,
    timestamp: Date.now(),
    universeSize: symbols.length,
    excluded,
    regime,
    allScores,
    top20,
  };
}