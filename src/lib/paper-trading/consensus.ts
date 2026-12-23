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

/**
 * Trade gate: a symbol is tradable only when BOTH of these strategies give
 * the same direction. The weights are used for the confidence label; they do
 * not change the vote count.
 */
export const TRADE_AGREEMENT = [
  { id: "ema_momentum", name: "EMA Momentum", weight: 0.1 },
  { id: "volume_zone", name: "Volume Zone Master", weight: 0.6 },
] as const;

/** Symbols where both required strategies say BUY (or both say SELL). */
export function agreementSets(scan: {
  lists: Record<string, string[]>;
}): { buy: Set<string>; sell: Set<string> } {
  const both = (dir: "buy" | "sell") => {
    const [a, b] = TRADE_AGREEMENT;
    const first = new Set(scan.lists[`${a.id}|${dir}`] ?? []);
    const second = new Set(scan.lists[`${b.id}|${dir}`] ?? []);
    return new Set([...first].filter((s) => second.has(s)));
  };
  return { buy: both("buy"), sell: both("sell") };
}

/** Keep only consensus rows whose direction both required strategies agree on. */
export function filterByAgreement(
  consensus: ConsensusResult[],
  scan: { lists: Record<string, string[]> },
): ConsensusResult[] {
  const { buy, sell } = agreementSets(scan);
  return consensus.filter((c) =>
    c.direction === "BUY" ? buy.has(c.symbol) : c.direction === "SELL" ? sell.has(c.symbol) : false,
  );
}

/**
 * The trade gate itself: every symbol where both required strategies agree.
 * The 10-strategy vote counts stay on the row for display, but agreement is
 * what makes a symbol tradable.
 */
export function agreementConsensus(scan: {
  strategies: { id: string }[];
  lists: Record<string, string[]>;
}): ConsensusResult[] {
  const { buy, sell } = agreementSets(scan);
  const out: ConsensusResult[] = [];
  const add = (symbol: string, direction: "BUY" | "SELL") => {
    const buyVotes = scan.strategies.filter((s) => (scan.lists[`${s.id}|buy`] ?? []).includes(symbol)).length;
    const sellVotes = scan.strategies.filter((s) => (scan.lists[`${s.id}|sell`] ?? []).includes(symbol)).length;
    const supporting = TRADE_AGREEMENT.filter((a) =>
      (scan.lists[`${a.id}|${direction === "BUY" ? "buy" : "sell"}`] ?? []).includes(symbol),
    ).map((a) => a.id);
    out.push({
      symbol,
      buyVotes,
      sellVotes,
      holdVotes: scan.strategies.length - buyVotes - sellVotes,
      direction,
      qualified: true,
      supporting,
      opposing: [],
    });
  };
  for (const s of buy) add(s, "BUY");
  for (const s of sell) add(s, "SELL");
  return out;
}

/** Confidence 0-100 from the two required strategies' weights. */
export function agreementScore(scan: { lists: Record<string, string[]> }, symbol: string, direction: "BUY" | "SELL"): number {
  const dir = direction === "BUY" ? "buy" : "sell";
  let score = 0;
  for (const s of TRADE_AGREEMENT) {
    if ((scan.lists[`${s.id}|${dir}`] ?? []).includes(symbol)) score += s.weight;
  }
  return Math.round(score * 100);
}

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