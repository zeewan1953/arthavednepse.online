import "server-only";
import { getNepse, safeNepseCall, cached, resolveSecurityId } from "@/lib/nepse";
import { getProviderId, type BarRow } from "@/lib/charting/store";

/**
 * Chart data straight from NEPSE (nepalstock.com), live, no storage in front.
 *
 * Everything the chart draws comes from the official NEPSE public API:
 *  - stocks:  GET /api/nots/market/security/price/<id> (daily OHLCV history,
 *             paged, up to ~2000 rows per call) + the per-minute security
 *             graph for the current session.
 *  - indices: GET /api/nots/index/history/<exchangeIndexId> (daily OHLC,
 *             paged) + the per-minute index graph for the current session.
 *
 * The @rumess/nepse-api client handles the public token handshake itself,
 * so these calls need no login and carry no private data. Nothing is
 * invented: a day the source does not return is not drawn.
 */
export type DirectBar = BarRow;

type PriceRow = {
  businessDate?: string;
  openPrice?: number;
  highPrice?: number;
  lowPrice?: number;
  closePrice?: number;
  previousDayClosePrice?: number;
  totalTradedQuantity?: number;
  totalTradedValue?: number;
  totalTrades?: number;
};

type IndexRow = {
  businessDate?: string;
  openIndex?: number;
  highIndex?: number;
  lowIndex?: number;
  closingIndex?: number;
  absChange?: number;
  turnoverValue?: number;
  turnoverVolume?: number;
  totalTransaction?: number;
};

function finite(v: unknown): number | null {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function positive(v: unknown): number | null {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** One stock's full daily history straight from NEPSE, oldest first. */
export async function getStockDailyDirect(symbol: string): Promise<DirectBar[]> {
  const sym = symbol.toUpperCase();
  return cached(`direct-stock-${sym}`, 60_000, async () => {
    // Stored provider_id first: some traded symbols are missing from the
    // keymap/live feeds resolveSecurityId relies on, yet NEPSE still serves
    // their price history by the stored id. Fall back to the keymap only
    // when the stored id is absent.
    const storedId = await getProviderId(sym).catch(() => null);
    const id = storedId ?? (await resolveSecurityId(sym).catch(() => null));
    if (!id) return [];
    const out: DirectBar[] = [];
    // The endpoint answers up to ~2000 rows per page. Walk pages until a
    // page comes back short (or empty) — that is the real end.
    for (let page = 0; page < 12; page++) {
      const res = await safeNepseCall(
        () => getNepse().requestGETAPI<{ content?: PriceRow[]; totalPages?: number }>(
          `/api/nots/market/security/price/${id}?size=2000&page=${page}`,
        ),
        `Direct stock history ${sym} p${page}`,
      ).catch(() => null);
      const rows = res?.content ?? [];
      if (!rows.length) break;
      for (const r of rows) {
        const date = String(r.businessDate ?? "").slice(0, 10);
        const close = positive(r.closePrice);
        if (!date || close == null) continue;
        const open = positive(r.openPrice);
        const high = positive(r.highPrice);
        const low = positive(r.lowPrice);
        if (open == null || high == null || low == null || high < Math.max(open, close) || low > Math.min(open, close)) continue;
        const volume = finite(r.totalTradedQuantity);
        // Suspended / non-trading symbols: NEPSE fills every day with a flat
        // OHLC == last price and zero volume. That is not a real candle.
        // Skip it so no fake green candle is drawn on a closed day.
        if (open === high && high === low && low === close && !(volume && volume > 0)) continue;
        out.push({
          tradeDate: date,
          open,
          high,
          low,
          close,
          volume,
        });
      }
      const totalPages = res?.totalPages;
      if (typeof totalPages === "number" && page >= totalPages - 1) break;
      if (rows.length < 2000) break;
    }
    out.sort((a, b) => a.tradeDate.localeCompare(b.tradeDate));
    return out;
  });
}

/** One index's full daily history straight from NEPSE, oldest first. */
export async function getIndexDailyDirect(symbol: string): Promise<DirectBar[]> {
  const sym = symbol.toUpperCase();
  return cached(`direct-index-${sym}`, 60_000, async () => {
    const id = await getProviderId(sym).catch(() => null);
    if (!id) return [];
    const out: DirectBar[] = [];
    for (let page = 0; page < 12; page++) {
      const res = await safeNepseCall(
        () => getNepse().requestGETAPI<{ content?: IndexRow[]; totalPages?: number }>(
          `/api/nots/index/history/${id}?size=500&page=${page}`,
        ),
        `Direct index history ${id} p${page}`,
      ).catch(() => null);
      const rows = res?.content ?? [];
      if (!rows.length) break;
      for (const r of rows) {
        const date = String(r.businessDate ?? "").slice(0, 10);
        const close = positive(r.closingIndex);
        if (!date || close == null) continue;
        const absChange = finite(r.absChange);
        const open=positive(r.openIndex),high=positive(r.highIndex),low=positive(r.lowIndex);
        if(open==null||high==null||low==null||high<Math.max(open,close)||low>Math.min(open,close))continue;
        out.push({
          tradeDate: date,
          open,
          high,
          low,
          close,
          volume: finite(r.turnoverVolume),
        });
        void absChange;
      }
      const totalPages = res?.totalPages;
      if (typeof totalPages === "number" && page >= totalPages - 1) break;
      if (rows.length < 500) break;
    }
    out.sort((a, b) => a.tradeDate.localeCompare(b.tradeDate));
    return out;
  });
}
