import { buildStrategyScan, type ScanInput } from "@/lib/strategy-scan";
import type { Bar } from "@/lib/charting/indicators";

export type StrategyVote = { id: string; name: string; signal: "BUY" | "SELL" | "HOLD" };

export type ConsensusResult = {
  symbol: string;
  buyVotes: number;
  sellVotes: number;
  holdVotes: number;
  direction: "BUY" | "SELL" | "HOLD";
  qualified: boolean;
  supporting: string[];
  opposing: string[];
};

export const CONSENSUS_THRESHOLD = 6;

export function consensusFromScan(scan: { strategies: { id: string; name: string }[]; lists: Record<string, string[]> }): ConsensusResult[] {
  const bySymbol = new Map<string, { buy: string[]; sell: string[] }>();
  for (const s of scan.strategies) {
    const buyList = scan.lists[`${s.id}|buy`] ?? [];
    const sellList = scan.lists[`${s.id}|sell`] ?? [];
    for (const sym of buyList) {
      const e = bySymbol.get(sym) ?? { buy: [], sell: [] };
      e.buy.push(s.id);
      bySymbol.set(sym, e);
    }
    for (const sym of sellList) {
      const e = bySymbol.get(sym) ?? { buy: [], sell: [] };
      e.sell.push(s.id);
      bySymbol.set(sym, e);
    }
  }
  const out: ConsensusResult[] = [];
  for (const [symbol, v] of bySymbol) {
    const buyVotes = v.buy.length;
    const sellVotes = v.sell.length;
    const holdVotes = scan.strategies.length - buyVotes - sellVotes;
    let direction: "BUY" | "SELL" | "HOLD" = "HOLD";
    if (buyVotes >= CONSENSUS_THRESHOLD && buyVotes > sellVotes) direction = "BUY";
    else if (sellVotes >= CONSENSUS_THRESHOLD && sellVotes > buyVotes) direction = "SELL";
    const qualified = direction !== "HOLD";
    out.push({
      symbol,
      buyVotes,
      sellVotes,
      holdVotes,
      direction,
      qualified,
      supporting: direction === "BUY" ? v.buy : direction === "SELL" ? v.sell : [],
      opposing: direction === "BUY" ? v.sell : direction === "SELL" ? v.buy : [],
    });
  }
  return out;
}

export function buildConsensus(inputs: ScanInput[]): { consensus: ConsensusResult[]; scan: any } {
  const scan = buildStrategyScan(inputs);
  return { consensus: consensusFromScan(scan as any), scan };
}