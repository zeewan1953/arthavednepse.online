"use client";

/**
 * NEPSE Datafeed adapter for TradingView Advanced Charts.
 *
 * Historical bars come from the app's UDF endpoint (`/api/chart/udf/history`),
 * which reads the chart database (symbols + daily bars + stored 1m candles).
 * The browser never asks a source API for candles. Real-time bars come from the
 * existing market socket (`subscribeUnifiedStream`); no second market-data
 * engine is created.
 *
 * Nothing is simulated: a live bar is only updated from an actual socket row,
 * only while the NEPSE session is open, and only for the symbol on the chart.
 */

import { subscribeUnifiedStream, getUnifiedStreamState, type MarketStreamState } from "@/lib/useMarketStream";
import { reconcileReason } from "@/lib/tradingview/liveReconcile";
import { nptDayStartSec } from "@/lib/charting/daily-time";
import { isNepseSessionMinute, isNepsePreOpenMinute } from "@/lib/charting/intraday-calendar";
import { canFormDailyCandle } from "@/lib/charting/intraday-calendar";

export type TvBar = {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
};

export type TvSymbolInfo = {
  name: string;
  ticker: string;
  description: string;
  type: string;
  session: string;
  timezone: string;
  exchange: string;
  listed_exchange: string;
  format: "price";
  pricescale: number;
  minmov: number;
  has_intraday: boolean;
  has_daily: boolean;
  has_weekly_and_monthly: boolean;
  supported_resolutions: string[];
  intraday_multipliers: string[];
  volume_precision: number;
  has_no_volume?: boolean;
  visible_plots_set?: "ohlcv" | "ohlc" | "c" | "hlc";
};

export type TvMark = {
  id: string | number;
  time: number;
  color: string | { border: string; background: string };
  text: string;
  label: string;
  labelFontColor: string;
  minSize: number;
};

export type TvSearchResult = {
  symbol: string;
  full_name: string;
  description: string;
  exchange: string;
  ticker: string;
  type: string;
};

type ResolveCallback = (info: TvSymbolInfo) => void;
type ErrorCallback = (reason: string) => void;
type SearchCallback = (items: TvSearchResult[]) => void;
type HistoryCallback = (bars: TvBar[], meta: { noData?: boolean; nextTime?: number }) => void;
type RealtimeCallback = (bar: TvBar) => void;

export type DatafeedConfig = {
  supported_resolutions: string[];
  supports_search: boolean;
  supports_group_request: boolean;
  supports_marks: boolean;
  supports_time: boolean;
  exchanges: Array<{ value: string; name: string; desc: string }>;
  symbols_types: Array<{ name: string; value: string }>;
};

const API = "/api/chart/udf";
const SUPPORTED_RESOLUTIONS = ["1", "2", "3", "5", "10", "15", "30", "45", "60", "1D", "1W", "1M"];
const INTRADAY_MULTIPLIERS = ["1", "2", "3", "5", "10", "15", "30", "45", "60"];
const NPT_OFFSET_SEC = 5 * 3600 + 45 * 60;

export function normalizeSymbol(raw: string): string {
  const symbol = raw.replace(/^NEPSE:/i, "").trim().toUpperCase();
  return symbol === "NEPSE" || symbol === "INDEX" ? "NEPSE INDEX" : symbol;
}

function liveRowSymbol(symbol: string): string {
  const s = normalizeSymbol(symbol);
  return s === "NEPSE INDEX" || s === "NEPSE" ? "NEPSE" : s;
}

function isDailyResolution(resolution: string): boolean {
  return resolution === "1D" || resolution === "D" || resolution === "1W" || resolution === "1M";
}

function sessionBucketStart(sec: number, minutes: number): number {
  const size = minutes * 60;
  return Math.floor((sec + NPT_OFFSET_SEC) / size) * size - NPT_OFFSET_SEC;
}

// One formatter for the whole session. Creating an Intl formatter on every
// socket tick was wasted work in the live path.
const NPT_DAY_FORMAT = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kathmandu",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function nptTradeDate(ms: number): string {
  return NPT_DAY_FORMAT.format(new Date(ms));
}

function dayStartMs(dateKey: string): number {
  // 00:00 UTC-equivalent of the NPT trading date, so the chart (which only
  // supports UTC) displays the correct NPT date.
  return (nptDayStartSec(dateKey) + NPT_OFFSET_SEC) * 1000;
}

function weekKey(isoDate: string): string {
  // isoDate is an NPT calendar date. Group by NPT week (Sunday start).
  const d = new Date(`${isoDate}T12:00:00+05:45`);
  const dow = d.getUTCDay(); // 0 = Sunday
  const start = new Date(d);
  start.setUTCDate(d.getUTCDate() - dow);
  // Convert back to NPT date string.
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kathmandu", year: "numeric", month: "2-digit", day: "2-digit" }).format(start);
}

function monthKey(isoDate: string): string {
  return isoDate.slice(0, 7);
}

async function readError(res: Response): Promise<string> {
  try {
    const j = (await res.json()) as { errmsg?: string; error?: string };
    return j?.errmsg ?? j?.error ?? `HTTP ${res.status}`;
  } catch {
    return `HTTP ${res.status}`;
  }
}

type Sub = {
  symbol: string;
  resolution: string;
  onRealtime: RealtimeCallback;
  onResetCacheNeeded: (() => void) | null;
  lastBar: TvBar | null;
  lastEmittedClose: number | null;
};

export type DatafeedHooks = {
  onLoadingChange?: (loading: boolean) => void;
  onBarUpdate?: (info: { symbol: string; resolution: string; bar: TvBar; count?: number; pct?: number | null }) => void;
};

export class NepseDatafeed {
  constructor(
    public adjustMode: "adj" | "unadj" = "adj",
    private hooks: DatafeedHooks = {},
  ) {}
  setAdjustMode(mode: "adj" | "unadj"): void {
    this.adjustMode = mode;
    this.historyRequests.clear();
  }
  private subs = new Map<string, Sub>();
  private detach: (() => void) | null = null;
  private poller: ReturnType<typeof setInterval> | null = null;
  private livePoller: ReturnType<typeof setInterval> | null = null;
  private historyRequests = new Map<string, Promise<{ bars: TvBar[]; nextTime?: number }>>();
  // The full symbol list (807 rows, ~140 KB) is requested whenever the search
  // box opens. Hold it for 10 minutes so opening search is instant.
  private searchCache = new Map<string, { at: number; items: TvSearchResult[] }>();
  private symbolCache = new Map<string, { at: number; info: TvSymbolInfo }>();
  private marksCache = new Map<string, { at: number; items: TvMark[] }>();
  // Reconnection reconciliation state.
  private lastSequence = 0;
  private wasConnected = false;
  private disconnectedAt = 0;
  private lastResetAt = 0;

  onReady(callback: (config: DatafeedConfig) => void): void {
    const config: DatafeedConfig = {
      supported_resolutions: SUPPORTED_RESOLUTIONS,
      supports_search: true,
      supports_group_request: false,
      supports_marks: true,
      supports_time: true,
      exchanges: [{ value: "NEPSE", name: "NEPSE", desc: "Nepal Stock Exchange" }],
      symbols_types: [
        { name: "Stock", value: "stock" },
        { name: "Index", value: "index" },
        { name: "Mutual Fund", value: "mutual_fund" },
        { name: "Debenture", value: "debenture" },
      ],
    };
    // The library requires an asynchronous ready callback.
    setTimeout(() => callback(config), 0);
  }

  async searchSymbols(
    userInput: string,
    _exchange: string,
    _symbolType: string,
    onResult: SearchCallback,
    onError?: ErrorCallback,
  ): Promise<void> {
    const limit = 30;
    const query = userInput.trim();
    const key = query.toUpperCase();
    const cached = this.searchCache.get(key);
    if (cached && Date.now() - cached.at < (query ? 120_000 : 600_000)) {
      onResult(cached.items);
      return;
    }
    try {
      const res = await fetch(
        `${API}/search?query=${encodeURIComponent(query)}&limit=${Math.max(1, Math.min(limit || 30, 100))}`,
        { cache: "no-store", credentials: "include", signal: AbortSignal.timeout(60_000) },
      );
      if (!res.ok) {
        onError?.(await readError(res));
        return;
      }
      const rows = (await res.json()) as Array<Record<string, unknown>>;
      const items: TvSearchResult[] = (Array.isArray(rows) ? rows : []).map((r) => ({
          symbol: String(r.symbol ?? ""),
          full_name: String(r.full_name ?? `NEPSE:${r.symbol ?? ""}`),
          description: String(r.description ?? r.symbol ?? ""),
          exchange: String(r.exchange ?? "NEPSE"),
          ticker: String(r.ticker ?? r.symbol ?? ""),
        type: String(r.type ?? "stock"),
      }));
      this.searchCache.set(key, { at: Date.now(), items });
      if (this.searchCache.size > 40) {
        const oldest = [...this.searchCache.entries()].sort((a, b) => a[1].at - b[1].at)[0];
        if (oldest) this.searchCache.delete(oldest[0]);
      }
      onResult(items);
    } catch (e) {
      onError?.((e as Error)?.message ?? "Symbol search failed");
    }
  }

  async resolveSymbol(
    symbolName: string,
    onResolve: ResolveCallback,
    onError: ErrorCallback,
  ): Promise<void> {
    const symbol = normalizeSymbol(symbolName);
    const cached = this.symbolCache.get(symbol);
    if (cached && Date.now() - cached.at < 600_000) {
      onResolve(cached.info);
      return;
    }
    try {
      const res = await fetch(`${API}/symbols?symbol=${encodeURIComponent(symbol)}`, {
        cache: "no-store",
        credentials: "include",
        signal: AbortSignal.timeout(60_000),
      });
      if (!res.ok) {
        onError?.(await readError(res));
        return;
      }
      const j = (await res.json()) as Record<string, unknown>;
      if (!j || j.s === "error") {
        onError(String(j?.errmsg ?? `Unknown symbol: ${symbol}`));
        return;
      }
      const ticker = String(j.ticker ?? j.name ?? symbol);
      const info: TvSymbolInfo = {
        name: ticker,
        ticker,
        description: String(j.description ?? ticker),
        type: String(j.type ?? "stock"),
        session: String(j.session ?? "1100-1500:123456"),
        timezone: String(j.timezone ?? "Asia/Kathmandu"),
        exchange: String(j.exchange ?? "NEPSE"),
        listed_exchange: String(j.listed_exchange ?? "NEPSE"),
        format: "price",
        pricescale: Number(j.pricescale ?? 100),
        minmov: Number(j.minmov ?? 1),
        // Volume data is available and the Volume indicator is created by
        // default. volume_force_overlay is disabled in the widget, so the
        // Volume indicator lands in its own lower pane instead of overlaying
        // the candles. has_no_volume must be false, otherwise the library
        // treats the symbol as having no volume at all and never draws the
        // Volume bars.
        visible_plots_set: "ohlcv",
        has_intraday: true,
        has_daily: true,
        has_weekly_and_monthly: true,
        supported_resolutions: Array.isArray(j.supported_resolutions)
          ? (j.supported_resolutions as string[])
          : SUPPORTED_RESOLUTIONS,
        intraday_multipliers: Array.isArray(j.intraday_multipliers)
          ? (j.intraday_multipliers as string[])
          : INTRADAY_MULTIPLIERS,
        volume_precision: symbol === "NEPSE INDEX" || symbol === "NEPSE" || String(j.type ?? "") === "index"
          ? 2
          : Number(j.volume_precision ?? 0),
      };
      this.symbolCache.set(symbol, { at: Date.now(), info });
      onResolve(info);
    } catch (e) {
      onError((e as Error)?.message ?? "Symbol resolution failed");
    }
  }

  async getBars(
    symbolInfo: TvSymbolInfo,
    resolution: string,
    periodParams: { from: number; to: number; countBack: number; firstDataRequest: boolean },
    onResult: HistoryCallback,
    onError: ErrorCallback,
  ): Promise<void> {
    const symbol = normalizeSymbol(symbolInfo.ticker || symbolInfo.name);
    // The first screen needs only the newest candles. Older bars load when the
    // user scrolls, through the from/to range request below.
    // Load the whole available history into the active buffer on the first
    // request (no lazy loading / viewport slicing): this keeps price and
    // volume geometry aligned when the user pans or scrolls, because the
    // chart no longer fetches and merges partial chunks on the fly.
    const countBack = periodParams.firstDataRequest
      ? (resolution === "1D" || resolution === "1W" || resolution === "1M" ? 4000 : 500)
      : periodParams.countBack > 0
        // Keep a generous buffer on edge fills so a chunk never collapses to
        // a single bar (which desyncs the volume pane).
        ? Math.max(periodParams.countBack, 500)
        : 0;
    // TradingView passes from/to in seconds. Guard against millisecond values.
    const fromSecRaw = periodParams.from > 1e12 ? Math.floor(periodParams.from / 1000) : (periodParams.from || 0);
    // On the first request TradingView passes a recent `from`, which would
    // clip the history to that window even though countBack asks for more.
    // Ignore `from` on the first request so the UDF endpoint returns the full
    // latest countBack bars.
    const fromSec = periodParams.firstDataRequest ? 0 : fromSecRaw;
    const toSec = periodParams.to > 1e12 ? Math.floor(periodParams.to / 1000) : (periodParams.to || Math.floor(Date.now() / 1000) + 86400);
    const key = `${symbol}|${resolution}|${fromSec}|${toSec}|${countBack}`;
    // Every candle (daily, weekly, monthly, intraday) is read from the chart
    // database through the UDF endpoint. The browser never calls a source API.
    try {
      this.hooks.onLoadingChange?.(true);
      let pending = this.historyRequests.get(key);
      if (!pending) {
        const params = new URLSearchParams({
          symbol,
          resolution,
          from: String(fromSec),
          to: String(toSec),
          adjust: this.adjustMode,
          nocache: `${Date.now()}-${key}`,
        });
        if (countBack) params.set("countback", String(countBack));
        pending = (async () => {
          const res = await fetch(`${API}/history?${params}`, {
            cache: "no-store",
            credentials: "include",
            signal: AbortSignal.timeout(60_000),
          });
          if (!res.ok) throw new Error(await readError(res));
          const j = (await res.json()) as Record<string, unknown>;
          if (j?.s === "no_data") {
            const nextTime = Number(j?.nextTime);
            return { bars: [], nextTime: Number.isFinite(nextTime) && nextTime > 0 ? nextTime : undefined };
          }
          if (j?.s !== "ok") throw new Error(String(j?.errmsg ?? "History unavailable"));
          const t = Array.isArray(j.t) ? (j.t as number[]) : [];
          const o = Array.isArray(j.o) ? (j.o as number[]) : [];
          const h = Array.isArray(j.h) ? (j.h as number[]) : [];
          const l = Array.isArray(j.l) ? (j.l as number[]) : [];
          const c = Array.isArray(j.c) ? (j.c as number[]) : [];
          const v = Array.isArray(j.v) ? (j.v as number[]) : null;
          const bars: TvBar[] = [];
          const seen = new Set<number>();
          for (let i = 0; i < t.length; i++) {
            // Daily/weekly/monthly bars are shifted by the NPT offset so the
            // NPT trade date shows on the chart's UTC axis. Intraday bars keep
            // their real UTC timestamps; the widget's Asia/Kathmandu timezone
            // formats them as NPT.
            const isIntradayBar = /^\d+$/.test(resolution);
            const time = (Number(t[i]) + (isIntradayBar ? 0 : NPT_OFFSET_SEC)) * 1000;
            const open = Number(o[i]);
            const high = Number(h[i]);
            const low = Number(l[i]);
            const close = Number(c[i]);
            if (![time, open, high, low, close].every((n) => Number.isFinite(n))) continue;
            if (open <= 0 || high <= 0 || low <= 0 || close <= 0) continue;
            if (seen.has(time)) continue;
            seen.add(time);
            const vol = v ? Number(v[i]) : 0;
            bars.push({
              time,
              open,
              high,
              low,
              close,
              volume: Number.isFinite(vol) && vol > 0 ? vol : 0,
            });
          }
          bars.sort((a, b) => a.time - b.time);
          return { bars, nextTime: undefined };
        })().finally(() => {
          this.historyRequests.delete(key);
        });
        this.historyRequests.set(key, pending);
      }
      const result = await pending;
      const bars = result.bars;
      if (bars.length) {
        this.hooks.onBarUpdate?.({ symbol, resolution, bar: bars[bars.length - 1], count: bars.length });
      }
      onResult(bars, bars.length ? {} : { noData: true, nextTime: result.nextTime });
    } catch (e) {
      const msg = (e as Error)?.message ?? "History request failed";
      // Rate limits are temporary, not "no data": tell the library so it can retry.
      onError(msg);
    } finally {
      this.hooks.onLoadingChange?.(false);
    }
  }

  subscribeBars(
    symbolInfo: TvSymbolInfo,
    resolution: string,
    onRealtime: RealtimeCallback,
    subscriberUID: string,
    onResetCacheNeeded?: () => void,
  ): void {
    const symbol = normalizeSymbol(symbolInfo.ticker || symbolInfo.name);
    // No duplicate subscriptions for the same chart.
    this.subs.delete(subscriberUID);
    const sub: Sub = {
      symbol,
      resolution,
      onRealtime,
      onResetCacheNeeded: onResetCacheNeeded ?? null,
      lastBar: null,
      lastEmittedClose: null,
    };
        this.subs.set(subscriberUID, sub);

    this.ensureBridge();
    // Seed the last bar from history so the first tick updates the candle the
    // chart already shows instead of inventing a new one.
    void this.seedLastBar(sub);
  }

  unsubscribeBars(subscriberUID: string): void {
    this.subs.delete(subscriberUID);
    if (this.subs.size === 0) {
      this.lastSequence = 0;
      this.wasConnected = false;
      this.disconnectedAt = 0;
      this.stopBridge();
    }
  }

  getServerTime(callback: (time: number) => void): void {
    callback(Math.floor(Date.now() / 1000));
  }

  /**
   * Corporate actions for the visible range. The server merges one ex-date into
   * one mark; nothing is generated on the client.
   */
  async getMarks(
    symbolInfo: TvSymbolInfo,
    from: number,
    to: number,
    onData: (marks: TvMark[]) => void,
    resolution: string,
  ): Promise<void> {
    const symbol = normalizeSymbol(symbolInfo.ticker || symbolInfo.name);
    const key = `${symbol}|${resolution}|${from}|${to}`;
    const cached = this.marksCache.get(key);
    if (cached && Date.now() - cached.at < 600_000) {
      onData(cached.items);
      return;
    }
    try {
      const res = await fetch(`${API}/marks?symbol=${encodeURIComponent(symbol)}&from=${from}&to=${to}`, {
        cache: "no-store",
        credentials: "include",
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) return;
      const rows = (await res.json()) as TvMark[];
      if (!Array.isArray(rows)) return;
      // Daily marks carry UTC midnight. An intraday bar starts at 11:00 NPT
      // (05:15 UTC), so move the mark to that day's first session bar.
      const daily = isDailyResolution(resolution);
      const items = rows.map((m) => (daily ? m : { ...m, time: m.time + NPT_OFFSET_SEC }));
      this.marksCache.set(key, { at: Date.now(), items });
      if (this.marksCache.size > 60) {
        const oldest = [...this.marksCache.entries()].sort((a, b) => a[1].at - b[1].at)[0];
        if (oldest) this.marksCache.delete(oldest[0]);
      }
      onData(items);
    } catch {
      /* marks are optional: the candles stay usable without them */
    }
  }

  private async seedLastBar(sub: Sub): Promise<void> {
    try {
      const params = new URLSearchParams({
        symbol: sub.symbol,
        resolution: sub.resolution,
        to: String(Math.floor(Date.now() / 1000) + 86400),
        countback: "2",
        adjust: this.adjustMode,
      });
      const res = await fetch(`${API}/history?${params}`, {
        cache: "no-store",
        credentials: "include",
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) return;
      const j = (await res.json()) as Record<string, unknown>;
      if (j?.s !== "ok" || !Array.isArray(j.t) || !j.t.length) return;
      const i = (j.t as number[]).length - 1;
      const bar: TvBar = {
        time: Number((j.t as number[])[i]) * 1000,
        open: Number((j.o as number[])[i]),
        high: Number((j.h as number[])[i]),
        low: Number((j.l as number[])[i]),
        close: Number((j.c as number[])[i]),
        volume: Array.isArray(j.v) ? Number((j.v as number[])[i]) || 0 : 0,
      };
      if (!Number.isFinite(bar.open) || bar.open <= 0) return;
      sub.lastBar = bar;
      sub.lastEmittedClose = bar.close;
    } catch {
      /* the next tick can still create a bar while the session is open */
    }
  }

  private ensureBridge(): void {
    if (this.detach) return;
    this.detach = subscribeUnifiedStream((state) => { this.applyState(state); });
    // The stream may have delivered its snapshot before this datafeed registered,
    // and module instances can differ in dev/HMR, so also read the shared
    // window state and poll it: a missed initial snapshot no longer means no
    // live updates.
    if (this.poller) clearInterval(this.poller);
    this.poller = setInterval(() => {
      const us = (typeof window !== 'undefined' ? (window as any).__nepseStreamState : null) || getUnifiedStreamState();
      if (us && us.rows && us.rows.size > 0) this.applyState(us);
    }, 2000);
    const us = (typeof window !== 'undefined' ? (window as any).__nepseStreamState : null) || getUnifiedStreamState();
    if (us && us.rows && us.rows.size > 0) this.applyState(us);
    // Fast live API fallback: keep the chart updated even if the socket is
    // down or a tick is missed. Uses the existing /api/live endpoint.
    if (this.livePoller) clearInterval(this.livePoller);
    this.livePoller = setInterval(() => {
      void (async () => {
        try {
          const res = await fetch("/api/live", { cache: "no-store", credentials: "include", signal: AbortSignal.timeout(8_000) });
          if (!res.ok) return;
          const j = (await res.json()) as { data?: Array<{ symbol: string; lastTradedPrice: number; percentageChange: number; totalTradeQuantity: number; totalTradeValue: number; openPrice: number; highPrice: number; lowPrice: number }> };
          const rowsArr = Array.isArray(j?.data) ? j.data : [];
          if (!rowsArr.length) return;
          const rows = new Map<string, any>();
          for (const r of rowsArr) {
            if (!r?.symbol) continue;
            rows.set(String(r.symbol).toUpperCase(), {
              ltp: r.lastTradedPrice ?? null,
              pct: r.percentageChange ?? null,
              volume: r.totalTradeQuantity ?? null,
              value: r.totalTradeValue ?? null,
              open: r.openPrice ?? null,
              high: r.highPrice ?? null,
              low: r.lowPrice ?? null,
            });
          }
          // Index live value: NEPSE index is not in /api/live. Use nepse-summary
          // (reliable, cached 10s) as primary, index graph as fallback.
          // Also read totalValue (Rs turnover, matching NEPSE INDEX chart volume in Billions).
          let indexVal: number | null = null;
          let indexTurnover: number | null = null;
          let indexVolume: number | null = null;
          try {
            const sr = await fetch("/api/nepse-summary", { cache: "no-store", credentials: "include", signal: AbortSignal.timeout(8_000) });
            if (sr.ok) {
              const sj = (await sr.json()) as { nepseIndex?: number; totalValue?: number; totalVolume?: number };
              const v = Number(sj?.nepseIndex);
              if (Number.isFinite(v) && v > 0) indexVal = v;
              const tv = Number(sj?.totalValue);
              if (Number.isFinite(tv) && tv > 0) indexTurnover = tv;
              const tq = Number(sj?.totalVolume);
              if (Number.isFinite(tq) && tq > 0) indexVolume = tq;
            }
          } catch { /* ignore */ }
          if (indexVal == null) {
            try {
              const ir = await fetch("/api/index-graph", { cache: "no-store", credentials: "include", signal: AbortSignal.timeout(8_000) });
              if (ir.ok) {
                const ij = (await ir.json()) as { points?: Array<[number, number]> };
                const pts = Array.isArray(ij?.points) ? ij.points : [];
                if (pts.length) {
                  const last = pts[pts.length - 1];
                  const val = Array.isArray(last) ? Number(last[1]) : Number((last as any)?.value ?? (last as any)?.c);
                  if (Number.isFinite(val) && val > 0) indexVal = val;
                }
              }
            } catch { /* ignore */ }
          }
          if (indexVal != null) {
            // Volume bar shows real traded SHARES; turnover value stays separate.
            rows.set("NEPSE", { ltp: indexVal, pct: null, volume: indexVolume, value: indexTurnover, open: null, high: null, low: null });
          }
          if (!rows.size) return;
          const state: any = {
            rows,
            sequence: this.lastSequence,
            connected: true,
            transport: "poll",
            lastMessageAt: Date.now(),
            tradeDate: null,
            source: "live-api",
            lastSourceChangeAt: null,
            restoredFromCache: false,
            valuesUpdatedAt: Date.now(),
            stale: false,
          };
          this.applyState(state);
        } catch {
          /* ignore poll errors */
        }
      })();
    }, 2000);
  }

  private stopBridge(): void {
    if (this.poller) { clearInterval(this.poller); this.poller = null; }
    if (this.livePoller) { clearInterval(this.livePoller); this.livePoller = null; }
    if (!this.detach) return;
    this.detach();
    this.detach = null;
  }

  /**
   * A sequence gap or a fresh reconnect means the chart may have missed bars.
   * Ask the library to reload history, then seed the last bar again. The reset
   * is throttled so a burst of gap frames does not reload the chart repeatedly.
   */
  private requestReset(): void {
    const now = Date.now();
    if (now - this.lastResetAt < 10_000) return;
    this.lastResetAt = now;
    for (const sub of this.subs.values()) {
      try {
        sub.onResetCacheNeeded?.();
      } catch {
        /* one subscriber must not stop the others */
      }
      void this.seedLastBar(sub);
    }
  }

  private applyState(state: MarketStreamState): void {
    if (!this.subs.size) return;

    // Never treat a restored cache as a live tick.
    if (state.restoredFromCache || !state.rows.size) return;
    // A closed-session poll may contain an older summary or end-of-day snapshot.
    // It must never create or rewrite today's live chart candle.
    const nowSec = Math.floor(Date.now() / 1000);
    if (!isNepsePreOpenMinute(nowSec)) return;
    const now = Date.now();
    if (!state.connected) {
      this.wasConnected = false;
      if (!this.disconnectedAt) this.disconnectedAt = now;
      return;
    }
    const reason = reconcileReason(
      { sequence: this.lastSequence, wasConnected: this.wasConnected, disconnectedAt: this.disconnectedAt },
      { sequence: state.sequence, connected: state.connected },
      now,
    );
    this.wasConnected = true;
    this.disconnectedAt = 0;
    this.lastSequence = Math.max(this.lastSequence, state.sequence);
    if (reason) this.requestReset();
    const at = state.lastMessageAt;
    if (!at || Date.now() - at > 90_000) return;
    // Live updates are applied whenever fresh data arrives, for every
    // timeframe and every symbol. Historical bars are never rewritten;
    // only the current bar is updated.
    const nowMs = Date.now();
    const liveSessionMinute = isNepsePreOpenMinute(nowSec);
    for (const sub of this.subs.values()) {
      if (!liveSessionMinute) continue;
      const row = state.rows.get(liveRowSymbol(sub.symbol));
      if (!row || row.ltp == null || !Number.isFinite(row.ltp) || row.ltp <= 0) continue;
      const ltp = row.ltp;
      let bar: TvBar | null = null;
      if (isDailyResolution(sub.resolution)) {
        const dateKey = nptTradeDate(nowMs);
        if (!canFormDailyCandle(dateKey, nowSec)) continue;
        // Weekly and monthly bars are grouped by week/month, not by day, so
        // the live tick must land on the same bucket the history uses.
        let bucketDate = dateKey;
        if (sub.resolution === "1W") bucketDate = weekKey(dateKey);
        else if (sub.resolution === "1M") bucketDate = `${monthKey(dateKey)}-01`;
        const start = dayStartMs(bucketDate);
        const dayOpen = row.open != null && Number.isFinite(row.open) && row.open > 0 ? row.open : ltp;
        const dayHigh = row.high != null && Number.isFinite(row.high) && row.high > 0 ? Math.max(row.high, ltp) : ltp;
        const dayLow = row.low != null && Number.isFinite(row.low) && row.low > 0 ? Math.min(row.low, ltp) : ltp;
        if (sub.lastBar && sub.lastBar.time >= start) {
          bar = {
            ...sub.lastBar,
            high: Math.max(sub.lastBar.high, dayHigh),
            low: Math.min(sub.lastBar.low, dayLow),
            close: ltp,
            ...(sub.resolution === "1D" && row.volume != null && row.volume > 0
              ? { volume: Math.max(Number(sub.lastBar.volume ?? 0), row.volume) }
              : {}),
          };
        } else if (!sub.lastBar || sub.lastBar.time < start) {
          bar = { time: start, open: dayOpen, high: dayHigh, low: dayLow, close: ltp };
        }
      } else {
        const minutes = Number(sub.resolution);
        if (!Number.isFinite(minutes) || minutes <= 0) continue;
        const bucket = sessionBucketStart(Math.floor(nowMs / 1000), minutes) * 1000;
        if (sub.lastBar && sub.lastBar.time === bucket) {
          bar = {
            ...sub.lastBar,
            high: Math.max(sub.lastBar.high, ltp),
            low: Math.min(sub.lastBar.low, ltp),
            close: ltp,
          };
        } else if (!sub.lastBar || sub.lastBar.time < bucket) {
          // New real candle from a real tick. Volume stays unknown: the socket
          // carries the day total, not the per-minute volume.
          bar = { time: bucket, open: ltp, high: ltp, low: ltp, close: ltp };
        }
      }
      if (!bar) continue;
      const changed =
        !sub.lastBar ||
        bar.time !== sub.lastBar.time ||
        bar.close !== sub.lastBar.close ||
        bar.high !== sub.lastBar.high ||
        bar.low !== sub.lastBar.low ||
        bar.volume !== sub.lastBar.volume;
      if (!changed) continue;
            sub.lastBar = bar;
      sub.lastEmittedClose = bar.close;
      this.hooks.onBarUpdate?.({ symbol: sub.symbol, resolution: sub.resolution, bar, pct: row.pct ?? null });
      try {
        sub.onRealtime(bar);
      } catch {
        /* one bad subscriber must not stop the others */
      }
    }
  }
}
