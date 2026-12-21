import type { RankedPick, ScoreBreakdown } from "./types";

export type RankCandidate = {
  symbol: string;
  sector: string;
  score: ScoreBreakdown;
  setup: RankedPick["setup"];
  secondarySetups: RankedPick["secondarySetups"];
  triggerPrice: number;
  invalidationPrice: number;
  rsPercentile: number;
  turnover30dMedian: number;
  stopPrice: number;
  target1: number;
  target2: number;
  reasons: string[];
};

export function selectTop20(candidates: RankCandidate[], maxPerSector: number, minScore: number): RankCandidate[] {
  const eligible = candidates.filter((c) => c.score.total >= minScore);
  // sort by score desc, then rsPercentile desc, then turnover desc
  eligible.sort((a, b) => {
    if (b.score.total !== a.score.total) return b.score.total - a.score.total;
    if (b.rsPercentile !== a.rsPercentile) return b.rsPercentile - a.rsPercentile;
    return b.turnover30dMedian - a.turnover30dMedian;
  });
  const sectorCount = new Map<string, number>();
  const out: RankCandidate[] = [];
  for (const c of eligible) {
    const sc = sectorCount.get(c.sector) || 0;
    if (sc >= maxPerSector) continue;
    sectorCount.set(c.sector, sc + 1);
    out.push(c);
    if (out.length >= 20) break;
  }
  return out;
}