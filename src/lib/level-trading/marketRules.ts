// ─── NEPSE market rules — one verified file ─────────────────────────────────
// Every rule below was checked against published NEPSE/SEBON material for
// 2083/84 (sources listed). No other file in this app may hard-code a market
// rule: change it here and every plan, cost model and backtest follows.
//
// Verified on 2026-12-12 (27 Mangsir 2083):
//  - Trading week: Monday–Friday (moved from Sunday–Thursday on 6 Apr 2026).
//  - Session: pre-open 10:30–11:00, continuous trading 11:00–15:00 NPT.
//  - Single-stock daily limit: ±15% from the pre-open price (was ±10%).
//    Regulation 17(2) as amended, in force from 20 Apr 2026.
//  - Pre-open order band: ±5% from the previous close (was ±2%).
//  - Order band inside continuous trading: ±3% (was ±2%).
//  - Index circuit breakers: 5% within the first two hours → 15-minute halt;
//    8% at any time → market closed for the day (was 4/5/6%).
//  - Settlement: T+2 trading days.
//  - Broker commission slabs: 0.36% ≤ Rs 50k; 0.33% ≤ Rs 5 lakh;
//    0.31% ≤ Rs 20 lakh; 0.27% ≤ Rs 1 crore; 0.24% above (min Rs 10).
//  - SEBON fee 0.015% of trade value; DP charge Rs 25 per scrip per settlement.
//  - CGT (resident individual, since 22 Sep 2026): 5% for holding ≤365 days,
//    3.75% above 365 days; institutions 10%.
//
// Sources:
//  https://nepsense.com/guides/what-is-nepse
//  https://nepsense.com/guides/nepse-circuit-breaker
//  https://suman-pokhrel.com.np/nepse-new-trading-rules-2083.html
//  https://careerkyt.com/guides/capital-gains-tax-on-shares-nepal
//  https://kharchapatra.com/blog/nepse-settlement-t2-circuit-breaker-nepal

export const MARKET_RULES_VERSION = "np-2083-84-a";

export type BrokerSlab = { upToTradeValueRs: number; pct: number };

export const MARKET_RULES = {
  version: MARKET_RULES_VERSION,
  verifiedOn: "2026-12-12",
  timezone: "Asia/Kathmandu",
  /** JS getDay(): 0 = Sunday … 6 = Saturday. NEPSE now trades Mon–Fri. */
  tradingWeekdays: [1, 2, 3, 4, 5] as number[],
  session: { preOpenStart: "10:30", preOpenEnd: "10:45", open: "11:00", close: "15:00" },
  dailyPriceLimitPct: 15,
  preOpenLimitPct: 5,
  continuousOrderBandPct: 3,
  indexCircuit: {
    firstTierPct: 5,
    firstTierWindowHours: 2,
    haltMinutes: 15,
    closePct: 8,
  },
  settlementDays: 2,
  minLot: 10,
  brokerCommissionSlabs: [
    { upToTradeValueRs: 50_000, pct: 0.36 },
    { upToTradeValueRs: 500_000, pct: 0.33 },
    { upToTradeValueRs: 2_000_000, pct: 0.31 },
    { upToTradeValueRs: 10_000_000, pct: 0.27 },
    { upToTradeValueRs: Number.POSITIVE_INFINITY, pct: 0.24 },
  ] as BrokerSlab[],
  brokerCommissionMinRs: 10,
  sebonFeePct: 0.015,
  dpFeeRs: 25,
  cgt: {
    individualShortPct: 5,
    individualLongPct: 3.75,
    institutionPct: 10,
    longTermDays: 365,
  },
  dividendTaxPct: 5,
  /**
   * Public holidays beyond weekends. The DB has no verified holiday calendar,
   * so this list stays explicit: add a verified ISO date here and every
   * calendar function follows. Empty = weekday rule only (stated assumption).
   */
  holidays: [] as string[],
} as const;

export type FeeSide = "buy" | "sell";

export type FeeBreakdown = {
  tradeValue: number;
  brokerComm: number;
  sebonFee: number;
  dpFee: number;
  total: number;
};

/** Broker commission for a trade value, by the current slab. */
export function brokerCommission(tradeValueRs: number): number {
  const v = Math.max(0, tradeValueRs);
  const slab = MARKET_RULES.brokerCommissionSlabs.find((s) => v <= s.upToTradeValueRs) ??
    MARKET_RULES.brokerCommissionSlabs[MARKET_RULES.brokerCommissionSlabs.length - 1];
  return Math.max(MARKET_RULES.brokerCommissionMinRs, (v * slab.pct) / 100);
}

/** Full round-trip charge for one side (no CGT; CGT is on the sale only). */
export function calcTradeFees(qty: number, price: number): FeeBreakdown {
  const tradeValue = Math.max(0, qty) * Math.max(0, price);
  const brokerComm = tradeValue > 0 ? brokerCommission(tradeValue) : 0;
  const sebonFee = (tradeValue * MARKET_RULES.sebonFeePct) / 100;
  const dpFee = tradeValue > 0 ? MARKET_RULES.dpFeeRs : 0;
  const total = brokerComm + sebonFee + dpFee;
  const r2 = (n: number) => Math.round(n * 100) / 100;
  return {
    tradeValue: r2(tradeValue),
    brokerComm: r2(brokerComm),
    sebonFee: r2(sebonFee),
    dpFee: r2(dpFee),
    total: r2(total),
  };
}

/**
 * Dated CGT table (resident individual, listed shares). A backtest must use the
 * rate that was effective on the sale date, not today's rate.
 *  - to 2026-07-16: 7.5% (≤365 days) / 5% (>365 days), Income Tax Act 2082/83.
 *  - 2026-07-17 .. 2026-09-21: rate was changed twice this year; the value here
 *    (7.5% / 5%) is a placeholder and is flagged unverified in the report.
 *  - from 2026-09-22: 5% / 3.75% (Finance Ministry notice, Nepal Gazette).
 * Institutions: 10% throughout.
 */
export const CGT_SCHEDULE: Array<{
  from: string;
  shortPct: number;
  longPct: number;
  institutionPct: number;
  verified: boolean;
  source: string;
}> = [
  {
    from: "0000-01-01",
    shortPct: 7.5,
    longPct: 5,
    institutionPct: 10,
    verified: true,
    source: "Income Tax Act 2058, s.51 (2082/83 rate)",
  },
  {
    from: "2026-07-17",
    shortPct: 7.5,
    longPct: 5,
    institutionPct: 10,
    verified: false,
    source: "transition window — could not verify a separate notice",
  },
  {
    from: "2026-09-22",
    shortPct: 5,
    longPct: 3.75,
    institutionPct: 10,
    verified: true,
    source: "Finance Ministry notice, Nepal Gazette (22 Sep 2026)",
  },
];

/** The CGT row effective on a sale date. */
export function cgtRowFor(dateIso: string) {
  let row = CGT_SCHEDULE[0];
  for (const r of CGT_SCHEDULE) if (dateIso >= r.from) row = r;
  return row;
}

/** CGT on a realised gain (never on a loss), at the rate of the sale date. */
export function capitalGainsTax(opts: {
  gainRs: number;
  holdingDays: number;
  /** ISO date of the sale; default = today (current rates). */
  saleDate?: string;
  institution?: boolean;
}): { pct: number; taxRs: number } {
  const gain = Math.max(0, opts.gainRs);
  const row = cgtRowFor(opts.saleDate ?? new Date().toISOString().slice(0, 10));
  const pct = opts.institution
    ? row.institutionPct
    : opts.holdingDays > MARKET_RULES.cgt.longTermDays
      ? row.longPct
      : row.shortPct;
  return { pct, taxRs: Math.round(((gain * pct) / 100) * 100) / 100 };
}

/** Daily upper/lower price limits for a stock (from the pre-open price). */
export function priceBand(referencePrice: number): { lower: number; upper: number } {
  const k = MARKET_RULES.dailyPriceLimitPct / 100;
  return {
    lower: Math.round(referencePrice * (1 - k) * 100) / 100,
    upper: Math.round(referencePrice * (1 + k) * 100) / 100,
  };
}

/** True when the close sits at the daily limit (a lock: a stop may not fill). */
export function isLimitLock(prevClose: number, close: number): boolean {
  if (!(prevClose > 0) || !(close > 0)) return false;
  const move = Math.abs(close / prevClose - 1) * 100;
  return move >= MARKET_RULES.dailyPriceLimitPct - 0.15;
}

/** NPT date parts for any instant. */
export function nptParts(instant: Date | number): { date: string; weekday: number; minutes: number } {
  const d = typeof instant === "number" ? new Date(instant) : instant;
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: MARKET_RULES.timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    weekday: "short",
  });
  const parts = fmt.formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday"));
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    weekday: wd,
    minutes: Number(get("hour")) * 60 + Number(get("minute")),
  };
}

/** A session can exist only on a trading weekday that is not a listed holiday. */
export function isTradingDay(dateIso: string): boolean {
  const d = new Date(`${dateIso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return false;
  const wd = d.getUTCDay();
  if (!MARKET_RULES.tradingWeekdays.includes(wd)) return false;
  return !MARKET_RULES.holidays.includes(dateIso);
}

/** Market phase at an instant, in NPT. */
export function marketPhase(instant: Date | number = Date.now()): "closed" | "pre-open" | "open" | "after-close" {
  const { weekday, minutes, date } = nptParts(instant);
  if (!MARKET_RULES.tradingWeekdays.includes(weekday) || MARKET_RULES.holidays.includes(date)) return "closed";
  const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
  if (minutes < toMin(MARKET_RULES.session.preOpenStart)) return "closed";
  if (minutes < toMin(MARKET_RULES.session.open)) return "pre-open";
  if (minutes <= toMin(MARKET_RULES.session.close)) return "open";
  return "after-close";
}

/** The next trading day (ISO date) strictly after `dateIso`. */
export function nextTradingDay(dateIso: string): string {
  const d = new Date(`${dateIso}T00:00:00Z`);
  for (let i = 1; i <= 20; i++) {
    d.setUTCDate(d.getUTCDate() + 1);
    const iso = d.toISOString().slice(0, 10);
    if (isTradingDay(iso)) return iso;
  }
  return dateIso;
}

/** Add N trading days (used for T+2 settlement and the 5-day hold rule). */
export function addTradingDays(dateIso: string, n: number): string {
  let out = dateIso;
  for (let i = 0; i < Math.max(0, n); i++) out = nextTradingDay(out);
  return out;
}
