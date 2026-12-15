/**
 * Zero-sum floorsheet builder.
 *
 * For one symbol over a stored range, the floorsheet proves a zero-sum
 * identity: total quantity bought across all buyer brokers equals total
 * quantity sold across all seller brokers (every trade has a buyer and a
 * seller). This builder sums stored broker_daily_agg rows into the two
 * sides NepseAlpha shows:
 *   - Holding: per buyer broker, quantity held (bought) + avg buy rate
 *   - Release: per seller broker, quantity released (sold, shown negative)
 *     + avg sell rate
 * Identity check: sum(buyQty) must equal sum(sellQty). A mismatch means
 * the stored rows are incomplete for that symbol/range, so the builder
 * returns `balanced: false` and drops nothing silently — callers show the
 * mismatch counts instead of inventing a balancing row.
 *
 * Pure function: no DB access here. The API route fetches rows and passes
 * them in. Invalid rows (negative or non-finite amounts, empty symbol or
 * broker id) are dropped and counted, never repaired.
 */

export type ZeroSumRow = {
  brokerId: string;
  buyQty: number;
  buyAmt: number;
  sellQty: number;
  sellAmt: number;
};

export type ZeroSumSide = {
  brokerId: string;
  qty: number;
  amt: number;
  avgRate: number | null;
  sharePct: number | null;
};

export type ZeroSumResult = {
  symbol: string;
  fromDate: string | null;
  toDate: string | null;
  daysUsed: number;
  holding: ZeroSumSide[];
  release: ZeroSumSide[];
  totalBuyQty: number;
  totalSellQty: number;
  totalBuyAmt: number;
  totalSellAmt: number;
  totalHolding: number;
  totalRelease: number;
  buyerBrokers: number;
  sellerBrokers: number;
  balanced: boolean;
  diffQty: number;
  droppedInvalid: number;
  ltp: number | null;
};

function validRow(r: ZeroSumRow): boolean {
  return (
    typeof r.brokerId === "string" &&
    r.brokerId.trim() !== "" &&
    Number.isFinite(r.buyQty) &&
    Number.isFinite(r.buyAmt) &&
    Number.isFinite(r.sellQty) &&
    Number.isFinite(r.sellAmt) &&
    r.buyQty >= 0 &&
    r.buyAmt >= 0 &&
    r.sellQty >= 0 &&
    r.sellAmt >= 0
  );
}

export function buildZeroSum(
  symbol: string,
  rows: ZeroSumRow[],
  opts: { fromDate?: string | null; toDate?: string | null; daysUsed?: number; ltp?: number | null } = {},
): ZeroSumResult {
  const clean = rows.filter(validRow);
  const droppedInvalid = rows.length - clean.length;

  const byBroker = new Map<string, { buyQty: number; buyAmt: number; sellQty: number; sellAmt: number }>();
  for (const r of clean) {
    const cur = byBroker.get(r.brokerId) ?? { buyQty: 0, buyAmt: 0, sellQty: 0, sellAmt: 0 };
    cur.buyQty += r.buyQty;
    cur.buyAmt += r.buyAmt;
    cur.sellQty += r.sellQty;
    cur.sellAmt += r.sellAmt;
    byBroker.set(r.brokerId, cur);
  }

  const totalBuyQty = [...byBroker.values()].reduce((a, b) => a + b.buyQty, 0);
  const totalSellQty = [...byBroker.values()].reduce((a, b) => a + b.sellQty, 0);
  const totalBuyAmt = [...byBroker.values()].reduce((a, b) => a + b.buyAmt, 0);
  const totalSellAmt = [...byBroker.values()].reduce((a, b) => a + b.sellAmt, 0);

  const holding: ZeroSumSide[] = [...byBroker.entries()]
    .filter(([, b]) => b.buyQty > 0)
    .map(([brokerId, b]) => ({
      brokerId,
      qty: b.buyQty,
      amt: b.buyAmt,
      avgRate: b.buyQty > 0 ? b.buyAmt / b.buyQty : null,
      sharePct: totalBuyQty > 0 ? (b.buyQty / totalBuyQty) * 100 : null,
    }))
    .sort((a, b) => b.qty - a.qty);

  const release: ZeroSumSide[] = [...byBroker.entries()]
    .filter(([, b]) => b.sellQty > 0)
    .map(([brokerId, b]) => ({
      brokerId,
      qty: -b.sellQty,
      amt: -b.sellAmt,
      avgRate: b.sellQty > 0 ? b.sellAmt / b.sellQty : null,
      sharePct: totalSellQty > 0 ? (b.sellQty / totalSellQty) * 100 : null,
    }))
    .sort((a, b) => a.qty - b.qty);

  const balanced = totalBuyQty === totalSellQty;

  return {
    symbol,
    fromDate: opts.fromDate ?? null,
    toDate: opts.toDate ?? null,
    daysUsed: opts.daysUsed ?? 0,
    holding,
    release,
    totalBuyQty,
    totalSellQty,
    totalBuyAmt,
    totalSellAmt,
    totalHolding: holding.reduce((a, x) => a + x.qty, 0),
    totalRelease: release.reduce((a, x) => a + x.qty, 0),
    buyerBrokers: holding.length,
    sellerBrokers: release.length,
    balanced,
    diffQty: totalBuyQty - totalSellQty,
    droppedInvalid,
    ltp: typeof opts.ltp === "number" && Number.isFinite(opts.ltp) ? opts.ltp : null,
  };
}
