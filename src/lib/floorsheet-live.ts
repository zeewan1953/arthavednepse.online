/**
 * Floorsheet Live Today — contract list builder.
 *
 * One row = one stored floorsheet contract:
 * contract no., stock symbol, buyer broker, seller broker,
 * quantity, rate and amount. Rows come only from floorsheet_trades
 * for one verified day. Invalid rows are dropped, never repaired:
 * a row needs a symbol, both broker ids, quantity > 0 and
 * amount >= 0, and rate = amount / quantity must be finite.
 */

export type FloorsheetLiveRow = {
  contractNo: number;
  symbol: string;
  buyer: string;
  seller: string;
  quantity: number;
  rate: number;
  amount: number;
};

export type FloorsheetLiveDay = {
  date: string;
  source: "database:floorsheet_trades";
  totalContracts: number;
  scanned: number;
  droppedInvalid: number;
  totalQuantity: number;
  totalAmount: number;
  rows: FloorsheetLiveRow[];
};

function positiveFinite(v: unknown): number | null {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** Build the day payload from raw stored rows (any order). Pure. */
export function buildFloorsheetLiveDay(date: string, raw: unknown[]): FloorsheetLiveDay {
  const clean: FloorsheetLiveRow[] = [];
  let dropped = 0;
  for (const r of raw) {
    const row = (r ?? {}) as Record<string, unknown>;
    const symbol = String(row.stockSymbol ?? "").trim().toUpperCase();
    const buyer = String(row.buyerMemberId ?? "").trim();
    const seller = String(row.sellerMemberId ?? "").trim();
    const quantity = positiveFinite(row.contractQuantity);
    const amount = positiveFinite(row.contractAmount);
    const order = positiveFinite(row.tradeOrder);
    if (
      !symbol || !buyer || !seller ||
      quantity === null || quantity <= 0 ||
      amount === null || amount < 0 ||
      order === null
    ) {
      dropped++;
      continue;
    }
    const rate = amount / quantity;
    if (!Number.isFinite(rate) || rate <= 0) {
      dropped++;
      continue;
    }
    clean.push({ contractNo: order, symbol, buyer, seller, quantity, rate, amount });
  }
  clean.sort((a, b) => a.contractNo - b.contractNo);
  return {
    date,
    source: "database:floorsheet_trades",
    totalContracts: clean.length,
    scanned: raw.length,
    droppedInvalid: dropped,
    totalQuantity: clean.reduce((s, x) => s + x.quantity, 0),
    totalAmount: clean.reduce((s, x) => s + x.amount, 0),
    rows: clean,
  };
}
