/**
 * Backward corporate-action adjustment for research backtests.
 *
 * Pure functions only. They never touch the source databases: the caller reads
 * corporate_actions and ohlcv_daily, builds an in-memory copy, and passes it
 * here. Adjusted prices are marked ADJUSTED_DATA by the caller.
 *
 * Convention (NEPSE): a "dividend" row carries a bonus percentage (stock
 * dividend) and a cash amount in NPR per share (cash dividend, percentage of
 * face value 100). Backward adjustment for bars before the ex-date:
 *   price_adj = (price - cash) / (1 + bonus/100)
 *   volume_adj = volume * (1 + bonus/100)
 * Cash-only rows use ratio 1.0. Rows without a book-closure (ex) date are
 * skipped and logged as MISSING_DATA.
 */
export type CorporateAction = {
  symbol: string;
  bonus: number; // percent, e.g. 5 = 5%
  cash: number; // NPR per share
  bookClosureDate: string | null;
  announcementDate?: string | null;
  status?: string | null;
};

export type AdjustmentLog = {
  symbol: string;
  bookClosureDate: string | null;
  bonus: number;
  cash: number;
  status: "applied" | "skipped_missing_ex_date" | "skipped_zero_action" | "skipped_unmapped";
  barsAdjusted: number;
};

export type Candle = {
  tradeDate: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

function ratioOf(a: CorporateAction): number {
  return 1 + (Number(a.bonus) || 0) / 100;
}

/**
 * Apply a list of corporate actions to a single symbol's candle series.
 * Actions are applied from newest to oldest so multiple events compound.
 * Returns a new array; the input is not mutated.
 */
export function adjustSeries(
  symbol: string,
  candles: Candle[],
  actions: CorporateAction[],
  log: AdjustmentLog[]
): Candle[] {
  const out: Candle[] = candles.map((c) => ({ ...c }));
  const applicable = actions
    .filter((a) => a.symbol === symbol)
    .slice()
    .sort((a, b) => {
      const da = a.bookClosureDate ?? "";
      const db = b.bookClosureDate ?? "";
      return db.localeCompare(da); // newest first
    });

  for (const a of applicable) {
    const bonus = Number(a.bonus) || 0;
    const cash = Number(a.cash) || 0;
    if (!a.bookClosureDate) {
      log.push({ symbol, bookClosureDate: null, bonus, cash, status: "skipped_missing_ex_date", barsAdjusted: 0 });
      continue;
    }
    if (bonus === 0 && cash === 0) {
      log.push({ symbol, bookClosureDate: a.bookClosureDate, bonus, cash, status: "skipped_zero_action", barsAdjusted: 0 });
      continue;
    }
    const ratio = ratioOf(a);
    let barsAdjusted = 0;
    for (const c of out) {
      if (c.tradeDate < a.bookClosureDate) {
        c.open = (c.open - cash) / ratio;
        c.high = (c.high - cash) / ratio;
        c.low = (c.low - cash) / ratio;
        c.close = (c.close - cash) / ratio;
        c.volume = c.volume * ratio;
        barsAdjusted++;
      }
    }
    log.push({ symbol, bookClosureDate: a.bookClosureDate, bonus, cash, status: "applied", barsAdjusted });
  }
  return out;
}

export function adjustAll(
  candlesBySymbol: Map<string, Candle[]>,
  actions: CorporateAction[]
): { adjusted: Map<string, Candle[]>; log: AdjustmentLog[]; coverage: { actionsTotal: number; applied: number; skippedMissing: number; skippedZero: number; symbolsWithActions: number; symbolsAdjusted: number; unmapped: string[] } } {
  const log: AdjustmentLog[] = [];
  const adjusted = new Map<string, Candle[]>();
  const symbolsWithActions = new Set(actions.map((a) => a.symbol));
  const chartSymbols = new Set(candlesBySymbol.keys());
  const unmapped = [...symbolsWithActions].filter((s) => !chartSymbols.has(s)).sort();

  let applied = 0;
  let skippedMissing = 0;
  let skippedZero = 0;
  let symbolsAdjusted = 0;

  for (const sym of candlesBySymbol.keys()) {
    const symActions = actions.filter((a) => a.symbol === sym);
    const before = candlesBySymbol.get(sym)!;
    const adj = adjustSeries(sym, before, symActions, log);
    adjusted.set(sym, adj);
    if (symActions.some((a) => a.bookClosureDate)) symbolsAdjusted++;
  }

  for (const e of log) {
    if (e.status === "applied") applied++;
    else if (e.status === "skipped_missing_ex_date") skippedMissing++;
    else if (e.status === "skipped_zero_action") skippedZero++;
  }

  return {
    adjusted,
    log,
    coverage: {
      actionsTotal: actions.length,
      applied,
      skippedMissing,
      skippedZero,
      symbolsWithActions: symbolsWithActions.size,
      symbolsAdjusted,
      unmapped,
    },
  };
}
