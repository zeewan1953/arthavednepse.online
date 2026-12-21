/**
 * Broker accumulation / distribution builder (ShareHub-style).
 *
 * "Accumulation" for one (stock, broker) over a stored range:
 *   netQty      = buyQty - sellQty                 (quantity accumulated)
 *   accumPct    = netQty / buyQty × 100           (how one-sided the broker
 *                 was; 92.44% means almost purely a buyer. ShareHub's
 *                 published definition.)
 *   avgBuyRate  = buyAmt / buyQty                 (reference support level)
 *   avgSellRate = sellAmt / sellQty
 *   brokeringAmt = buyAmt + sellAmt
 *
 * Accumulation rows: netQty > 0. Distribution rows: netQty < 0, with
 * distPct = |netQty| / sellQty × 100.
 *
 * Pure function. Invalid rows (negative or non-finite amounts, empty
 * symbol or broker) are dropped and counted, never repaired.
 */

export type AccumInputRow = {
  symbol: string;
  brokerId: string;
  buyQty: number;
  buyAmt: number;
  sellQty: number;
  sellAmt: number;
};

export type AccumRow = {
  symbol: string;
  brokerId: string;
  buyQty: number;
  buyAmt: number;
  avgBuyRate: number | null;
  sellQty: number;
  sellAmt: number;
  avgSellRate: number | null;
  netQty: number;
  netAmt: number;
  accumPct: number | null;
  distPct: number | null;
  turnoverAmt: number;
};

function valid(r: AccumInputRow): boolean {
  return (
    typeof r.symbol === "string" &&
    r.symbol.trim() !== "" &&
    typeof r.brokerId === "string" &&
    r.brokerId.trim() !== "" &&
    Number.isFinite(r.buyQty) &&
    Number.isFinite(r.buyAmt) &&
    Number.isFinite(r.sellQty) &&
    Number.isFinite(r.sellAmt) &&
    r.buyQty >= 0 &&
    r.buyAmt >= 0 &&
    r.sellQty >= 0 &&
    r.sellAmt >= 0 &&
    (r.buyQty > 0 || r.sellQty > 0)
  );
}

export function buildBrokerAccumulation(rows: AccumInputRow[]): {
  accumulation: AccumRow[];
  distribution: AccumRow[];
  droppedInvalid: number;
  aggBySymbol: Map<string, { totalBuyQty: number; totalSellQty: number }>;
} {
  const clean = rows.filter(valid);
  const droppedInvalid = rows.length - clean.length;

  const byKey = new Map<string, AccumRow>();
  const aggBySymbol = new Map<string, { totalBuyQty: number; totalSellQty: number }>();
  const aggFor = (symbol: string) => {
    const a = aggBySymbol.get(symbol) ?? { totalBuyQty: 0, totalSellQty: 0 };
    aggBySymbol.set(symbol, a);
    return a;
  };

  for (const r of clean) {
    aggFor(r.symbol).totalBuyQty += r.buyQty;
    aggFor(r.symbol).totalSellQty += r.sellQty;
  }

  for (const r of clean) {
    const key = `${r.symbol}|${r.brokerId}`;
    const cur =
      byKey.get(key) ??
      ({
        symbol: r.symbol,
        brokerId: r.brokerId,
        buyQty: 0,
        buyAmt: 0,
        avgBuyRate: null,
        sellQty: 0,
        sellAmt: 0,
        avgSellRate: null,
        netQty: 0,
        netAmt: 0,
        accumPct: null,
        distPct: null,
        turnoverAmt: 0,
      } as AccumRow);
    cur.buyQty += r.buyQty;
    cur.buyAmt += r.buyAmt;
    cur.sellQty += r.sellQty;
    cur.sellAmt += r.sellAmt;
    byKey.set(key, cur);
  }

  const all = [...byKey.values()];
  for (const r of all) {
    r.avgBuyRate = r.buyQty > 0 ? r.buyAmt / r.buyQty : null;
    r.avgSellRate = r.sellQty > 0 ? r.sellAmt / r.sellQty : null;
    r.netQty = r.buyQty - r.sellQty;
    r.netAmt = r.buyAmt - r.sellAmt;
    r.accumPct = r.buyQty > 0 && r.netQty > 0 ? (r.netQty / r.buyQty) * 100 : null;
    r.distPct = r.sellQty > 0 && r.netQty < 0 ? (Math.abs(r.netQty) / r.sellQty) * 100 : null;
    r.turnoverAmt = r.buyAmt + r.sellAmt;
  }

  const accumulation = all
    .filter((r) => r.netQty > 0)
    .sort((a, b) => b.netQty - a.netQty);
  const distribution = all
    .filter((r) => r.netQty < 0)
    .sort((a, b) => a.netQty - b.netQty);

  return { accumulation, distribution, droppedInvalid, aggBySymbol };
}
