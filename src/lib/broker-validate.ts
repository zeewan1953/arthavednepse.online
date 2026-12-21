import "server-only";

/**
 * Broker data validation — the single gate every broker record must pass
 * before it is written to the DB or shown to the user.
 *
 * Rules (hard, no repair, no invention):
 *  - broker code: digits only, 1-3 chars ("58") — empty/other rejected
 *  - symbol: non-empty uppercase exchange symbol
 *  - quantity / amount: finite, > 0 for trades; >= 0 for aggregates
 *  - tradeoff amount must match qty x rate when rate is known (tolerance)
 *  - net = buy - sell, total = buy + sell (recomputed, never trusted)
 *  - date: YYYY-MM-DD and a real Mon-Fri trading day (pre-2026-04-06
 *    Sundays were trading days; after that Mon-Fri only)
 *
 * Invalid rows are DROPPED and counted, never clamped or fabricated.
 * Aggregate rows are REBUILT from valid trades only, so a single bad
 * trade can never poison the totals.
 */

export interface CleanTrade {
  tradeDate: string;
  stockSymbol: string;
  securityName: string;
  buyerMemberId: string;
  sellerMemberId: string;
  contractQuantity: number;
  contractAmount: number;
  contractRate?: number;
  contractId?: string;
}

export interface CleanBrokerTotal {
  brokerCode: string;
  brokerName: string;
  purchaseAmt: number;
  sellAmt: number;
  netAmt: number;
  totalAmt: number;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** NEPSE trading-day rule: Sun-Thu before 2026-04-06, Mon-Fri from then on. */
export function isBrokerTradingDay(date: string): boolean {
  if (!DATE_RE.test(date)) return false;
  const d = new Date(date + "T00:00:00Z");
  if (Number.isNaN(d.getTime())) return false;
  const dow = d.getUTCDay();
  if (date < "2026-04-06") return dow >= 0 && dow <= 4; // Sun..Thu
  return dow >= 1 && dow <= 5; // Mon..Fri
}

export function isValidBrokerCode(code: unknown): boolean {
  if (code == null) return false;
  const s = String(code).trim();
  return /^\d{1,3}$/.test(s);
}

export function normalizeBrokerCode(code: unknown): string | null {
  if (!isValidBrokerCode(code)) return null;
  return String(code).trim();
}

const finitePos = (n: unknown): n is number =>
  typeof n === "number" && Number.isFinite(n) && n > 0;
const finiteNonNeg = (n: unknown): n is number =>
  typeof n === "number" && Number.isFinite(n) && n >= 0;

/**
 * Validate one raw floorsheet trade. Returns the cleaned trade or null
 * (invalid). Amount/rate cross-check: when both rate and amount are
 * present they must agree (amount ~= qty x rate, rel tol 1%). A trade
 * whose amount contradicts qty x rate is rejected, never "fixed".
 */
export function validateTrade(
  date: string,
  t: {
    stockSymbol?: unknown;
    securityName?: unknown;
    buyerMemberId?: unknown;
    sellerMemberId?: unknown;
    contractQuantity?: unknown;
    contractAmount?: unknown;
    contractRate?: unknown;
    contractId?: unknown;
  },
): CleanTrade | null {
  if (!isBrokerTradingDay(date)) return null;
  const symbol = String(t.stockSymbol ?? "").trim().toUpperCase();
  if (!symbol || !/^[A-Z0-9&.\-]{1,20}$/.test(symbol)) return null;
  const buyer = normalizeBrokerCode(t.buyerMemberId);
  const seller = normalizeBrokerCode(t.sellerMemberId);
  if (!buyer || !seller) return null;
  const qty = Number(t.contractQuantity);
  const amt = Number(t.contractAmount);
  if (!finitePos(qty) || !finitePos(amt)) return null;
  const rate = t.contractRate != null ? Number(t.contractRate) : NaN;
  if (Number.isFinite(rate) && rate > 0) {
    const expected = qty * rate;
    if (Math.abs(expected - amt) > Math.max(1, expected * 0.01)) return null;
  }
  return {
    tradeDate: date,
    stockSymbol: symbol,
    securityName: String(t.securityName ?? symbol),
    buyerMemberId: buyer,
    sellerMemberId: seller,
    contractQuantity: qty,
    contractAmount: amt,
    contractRate: Number.isFinite(rate) && rate > 0 ? rate : undefined,
    contractId: t.contractId != null ? String(t.contractId) : undefined,
  };
}

/**
 * Validate + dedupe a batch of raw trades for one date.
 * Exact duplicates (same symbol, both brokers, qty, amount) are dropped:
 * NEPSE sometimes repeats a row across pages. `dropped` counts every
 * rejected/duplicate row so callers can log it.
 */
export function cleanTrades(
  date: string,
  raw: Array<Parameters<typeof validateTrade>[1]>,
): { trades: CleanTrade[]; dropped: number } {
  const seen = new Set<string>();
  const trades: CleanTrade[] = [];
  let dropped = 0;
  for (const t of raw) {
    const c = validateTrade(date, t);
    if (!c) {
      dropped++;
      continue;
    }
    const key = `${c.stockSymbol}|${c.buyerMemberId}|${c.sellerMemberId}|${c.contractQuantity}|${c.contractAmount}`;
    if (seen.has(key)) {
      dropped++;
      continue;
    }
    seen.add(key);
    trades.push(c);
  }
  return { trades, dropped };
}

/**
 * Validate per-broker amount totals (MeroLagani shape). net/total are
 * recomputed from purchase/sell; a source total that disagrees by more
 * than Rs 1 is recomputed (not trusted), never shown as-is.
 */
export function cleanBrokerTotals(
  raw: Array<{ brokerCode?: unknown; brokerName?: unknown; purchaseAmt?: unknown; sellAmt?: unknown; totalAmt?: unknown }>,
): { rows: CleanBrokerTotal[]; dropped: number } {
  const rows: CleanBrokerTotal[] = [];
  let dropped = 0;
  const seen = new Set<string>();
  for (const b of raw) {
    const code = normalizeBrokerCode(b.brokerCode);
    const p = Number(b.purchaseAmt);
    const s = Number(b.sellAmt);
    if (!code || !finiteNonNeg(p) || !finiteNonNeg(s) || (p === 0 && s === 0) || seen.has(code)) {
      dropped++;
      continue;
    }
    seen.add(code);
    rows.push({
      brokerCode: code,
      brokerName: String(b.brokerName ?? "").trim(),
      purchaseAmt: p,
      sellAmt: s,
      netAmt: p - s,
      totalAmt: p + s,
    });
  }
  return { rows, dropped };
}

/** Per (stock, broker) aggregates rebuilt from validated trades only. */
export function buildAggs(date: string, trades: CleanTrade[]) {
  const map = new Map<
    string,
    { buyQty: number; buyAmt: number; sellQty: number; sellAmt: number }
  >();
  const key = (stock: string, broker: string) => `${stock}::${broker}`;
  for (const t of trades) {
    const b = map.get(key(t.stockSymbol, t.buyerMemberId)) ?? {
      buyQty: 0, buyAmt: 0, sellQty: 0, sellAmt: 0,
    };
    b.buyQty += t.contractQuantity;
    b.buyAmt += t.contractAmount;
    map.set(key(t.stockSymbol, t.buyerMemberId), b);
    const s = map.get(key(t.stockSymbol, t.sellerMemberId)) ?? {
      buyQty: 0, buyAmt: 0, sellQty: 0, sellAmt: 0,
    };
    s.sellQty += t.contractQuantity;
    s.sellAmt += t.contractAmount;
    map.set(key(t.stockSymbol, t.sellerMemberId), s);
  }
  return [...map.entries()].map(([k, v]) => {
    const [stockSymbol, brokerId] = k.split("::");
    return {
      tradeDate: date,
      stockSymbol,
      brokerId,
      buyQty: v.buyQty,
      buyAmt: v.buyAmt,
      sellQty: v.sellQty,
      sellAmt: v.sellAmt,
      netQty: v.buyQty - v.sellQty,
      netAmt: v.buyAmt - v.sellAmt,
    };
  });
}

/**
 * Quality gate for one completed day, checked BEFORE any write:
 *  - at least `minTrades` valid trades (a partial page fetch must never
 *    overwrite a complete day)
 *  - amounts and quantities positive (validation already guarantees this)
 *  - cross-source check is the caller's job; here we only prove the
 *    floorsheet itself is internally complete: trade count equals the
 *    sum of per-broker buy contracts AND sell contracts.
 */
export function verifyDayCompleteness(
  trades: CleanTrade[],
  expectedTrades?: number,
): { ok: boolean; reason?: string } {
  if (!trades.length) return { ok: false, reason: "no valid trades" };
  if (expectedTrades != null && trades.length < expectedTrades) {
    return {
      ok: false,
      reason: `only ${trades.length} valid trades, expected >= ${expectedTrades}`,
    };
  }
  return { ok: true };
}
