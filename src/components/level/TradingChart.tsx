"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  createChart, createSeriesMarkers, CandlestickSeries, BarSeries, LineSeries, AreaSeries, BaselineSeries, HistogramSeries,
  PriceScaleMode, CrosshairMode, LineStyle,
  type IChartApi, type ISeriesApi, type MouseEventParams, type Time, type UTCTimestamp, type LineData, type LogicalRange,
} from "lightweight-charts";
import {
  sma, ema, wma, vwap, tma, dma, supertrend, ichimoku, psar, bollinger, keltner, donchian,
  pivotLevels, autoFibLevels, type Bar as IndBar, type Pt,
} from "@/lib/charting/indicators";
import UpperPanel, { type ReplayState } from "./chart/UpperPanel";
import LowerPane from "./chart/LowerPane";
import { Icon } from "./chart/icons";
import { loadJson, saveJson, LS } from "./chart/storage";
import { isNepseRegularSession } from "@/lib/market-hours";
import { chartCacheKey, chartHistKey, readChartCache, writeChartCache, purgeOldCacheVersions } from "@/lib/chart-cache";
import type { SymRow } from "./chart/SymbolSearch";
import {
  DEFAULT_SETTINGS, COMPARE_COLORS,
  type ChartSettings, type ChartType, type CompareItem, type Drawing, type IndicatorConfig, type SavedLayout,
} from "./chart/types";

/**
 * NEPSE chart — TradingView-style upper panel + stored-data engine.
 * Data: /api/chart/udf/* (Turso stored candles). Live: poll every 60s.
 */

type UdfResp = { s: string; t?: number[]; o?: number[]; h?: number[]; l?: number[]; c?: number[]; v?: number[]; no_volume?: boolean };
type Bar = { t: number; o: number; h: number; l: number; c: number; v: number | null };
type Anchor = { time: number; price: number };
type Snapshot = { drawings: Drawing[]; indicators: IndicatorConfig[]; compare: CompareItem[] };
type CompareSeries = { symbol: string; color: string; points: Array<{ t: number; c: number }>; base: number };

const UP = "#00cc44";
const DOWN = "#e60000";
const DEFAULT_SYMBOL = "NEPSE INDEX";
const DRAW_COLORS = ["#2962ff", "#e91e63", "#00b33c", "#ff9800", "#7e57c2"];
const TF_LABEL: Record<string, string> = { "1": "1m", "2": "2m", "3": "3m", "5": "5m", "10": "10m", "15": "15m", "30": "30m", "45": "45m", "60": "1H", "1D": "1D", "1W": "1W", "1M": "1M" };

function canonical(input: string): string {
  const s = input.trim().toUpperCase();
  if (s === "NEPSE" || s === "NEPSE:INDEX" || s === "NEPSE INDEX") return DEFAULT_SYMBOL;
  return s;
}
const ticker = (sym: string) => (sym === DEFAULT_SYMBOL ? "NEPSE" : sym);
function fmt(n: number | null | undefined, digits = 2): string {
  if (n == null || !Number.isFinite(n)) return "-";
  return n.toLocaleString("en-IN", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}
function readUrl(): { symbol: string; resolution: string } {
  if (typeof window === "undefined") return { symbol: DEFAULT_SYMBOL, resolution: "1D" };
  const p = new URLSearchParams(window.location.search);
  const raw = p.get("symbol");
  const res = p.get("resolution");
  const okRes = res && Object.prototype.hasOwnProperty.call(TF_LABEL, res);
  return { symbol: raw ? canonical(raw) : DEFAULT_SYMBOL, resolution: okRes ? (res as string) : "1D" };
}
const isIntradayRes = (r: string) => r !== "1D" && r !== "1W" && r !== "1M";

/* ───────── client-side history cache + in-flight dedup ─────────
 * L1 in-memory cache so a repeat chart load / symbol switch back is instant.
 * In-flight requests for the same URL are shared (no duplicate fetches).
 */
function histTtlMs(url: string): number {
  // Daily/weekly/monthly bars change rarely; intraday bars change often.
  // Longer TTL = faster repeat loads; SWR still revalidates in background.
  return /resolution=(1D|1W|1M|D|W|M)/.test(url) ? 5 * 60_000 : 2_000;
}
const HIST_CACHE = new Map<string, { data: UdfResp; ts: number }>();
const HIST_INFLIGHT = new Map<string, Promise<UdfResp>>();
function mapPayload(j: UdfResp | null | undefined): Bar[] | null {
  if (!j || j.s !== "ok" || !j.t?.length) return null;
  const byTime = new Map<number, Bar>();
  for (let i = 0; i < j.t.length; i++) {
    const t = Number(j.t[i]);
    const o = Number(j.o?.[i]), h = Number(j.h?.[i]), l = Number(j.l?.[i]), c = Number(j.c?.[i]);
    if (!Number.isFinite(t) || t <= 0) continue;
    if (![o, h, l, c].every((n) => Number.isFinite(n) && n > 0)) continue;
    if (h < Math.max(o, c) || l > Math.min(o, c) || h < l) continue;
    const vRaw = j.no_volume ? null : (j.v?.[i] ?? null);
    const v = vRaw == null || !Number.isFinite(Number(vRaw)) ? null : Number(vRaw);
    byTime.set(t, { t, o, h, l, c, v });
  }
  if (!byTime.size) return null;
  return [...byTime.values()].sort((a, b) => a.t - b.t);
}

// Drop legacy cache versions once when the chart module loads.
if (typeof window !== "undefined") { void purgeOldCacheVersions().catch(() => undefined); }
async function fetchHistoryCached(url: string, _signal?: AbortSignal): Promise<UdfResp> {
  // Cache by series identity, not by the request URL: `to=now+86400` changes
  // every second and used to make every lookup miss.
  const key = chartHistKey(url);
  const cached = HIST_CACHE.get(key);
  const now = Date.now();
  if (cached && now - cached.ts < histTtlMs(url)) return cached.data;
  const existing = HIST_INFLIGHT.get(key);
  if (existing) return existing;
  const p = (async () => {
    // The shared request is intentionally NOT tied to one caller's abort
    // signal: if caller A switches symbol mid-flight, caller B still gets its
    // data instead of a shared AbortError. Each caller ignores stale results
    // via its own `alive` flag.
    const r = await fetch(url, { cache: "no-store" });
    const j = (await r.json()) as UdfResp;
    if (r.ok && j && j.s === "ok" && j.t?.length) {
      HIST_CACHE.set(key, { data: j, ts: Date.now() });
    }
    return j;
  })();
  HIST_INFLIGHT.set(key, p);
  try { await p; } finally { HIST_INFLIGHT.delete(key); }
  return p;
}

function heikinAshi(list: Bar[]): Bar[] {
  const out: Bar[] = [];
  let po = 0, pc = 0;
  for (let i = 0; i < list.length; i++) {
    const b = list[i];
    const c = (b.o + b.h + b.l + b.c) / 4;
    const o = i === 0 ? (b.o + b.c) / 2 : (po + pc) / 2;
    out.push({ t: b.t, o, h: Math.max(b.h, o, c), l: Math.min(b.l, o, c), c, v: b.v });
    po = o; pc = c;
  }
  return out;
}

function LegendContent({
  symbol, description, resolution, legend, showSymbolInfo, showOHLC, showVolumeValue, showIndicatorLegend,
  indicators, compareSeries, compareNormalized, change, changePct, up,
}: {
  symbol: string;
  description?: string;
  resolution: string;
  legend: (Bar & { prev: number | null }) | null;
  showSymbolInfo: boolean;
  showOHLC: boolean;
  showVolumeValue: boolean;
  showIndicatorLegend: boolean;
  indicators: IndicatorConfig[];
  compareSeries: CompareSeries[];
  compareNormalized: boolean;
  change: number | null;
  changePct: number | null;
  up: boolean;
}) {
  return (
    <>
      {showSymbolInfo && (
        <>
          <span className="font-black">{ticker(symbol)}</span>
          {description ? <span className="max-w-[86px] truncate opacity-70 sm:max-w-[220px]">{description}</span> : null}
          <span className="opacity-60">· {TF_LABEL[resolution] ?? resolution}</span>
        </>
      )}
      {showOHLC && legend && (
        <>
          <span className="opacity-70">O <b>{fmt(legend.o)}</b></span>
          <span className="opacity-70">H <b>{fmt(legend.h)}</b></span>
          <span className="opacity-70">L <b>{fmt(legend.l)}</b></span>
          <span className="opacity-70">C <b>{fmt(legend.c)}</b></span>
          {change != null && changePct != null && (
            <span className={up ? "font-bold text-[#00b33c]" : "font-bold text-[#e60000]"}>{up ? "+" : ""}{fmt(change)} ({up ? "+" : ""}{fmt(changePct)}%)</span>
          )}
          {showVolumeValue && (
            <span className="opacity-70">Vol <b>{legend.v == null ? "-" : legend.v.toLocaleString("en-IN")}</b></span>
          )}
        </>
      )}
      {showIndicatorLegend && indicators.some((c) => c.visible && c.pane === "overlay") && (
        <span className="flex flex-wrap gap-x-2">
          {indicators.filter((c) => c.visible && c.pane === "overlay").map((c) => (
            <span key={c.id} style={{ color: c.color }} className="font-bold">
              {c.label}{Object.keys(c.params).length ? ` ${Object.values(c.params).join(" ")}` : ""}
            </span>
          ))}
        </span>
      )}
      {compareSeries.length > 0 && (
        <span className="flex flex-wrap gap-x-2">
          {compareSeries.map((cs) => (
            <span key={cs.symbol} style={{ color: cs.color }} className="font-bold">{cs.symbol}{compareNormalized ? " %" : ""}</span>
          ))}
        </span>
      )}
    </>
  );
}

function IconBtn({ name, title, active, onClick, disabled }: { name: string; title: string; active?: boolean; onClick?: () => void; disabled?: boolean }) {
  return (
    <button type="button" title={title} aria-label={title} disabled={disabled} onClick={onClick} className={`rounded p-2 transition-colors disabled:opacity-35 ${active ? "bg-[#2962ff] text-white" : "text-muted hover:bg-[#eef4ff] hover:text-foreground"}`}>
      <Icon name={name} size={16} />
    </button>
  );
}

export default function TradingChart() {
  const rootRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const markersRef = useRef<{ detach: () => void } | null>(null);
  const barRef = useRef<ISeriesApi<"Bar"> | null>(null);
  const lineRef = useRef<ISeriesApi<"Line"> | null>(null);
  const areaRef = useRef<ISeriesApi<"Area"> | null>(null);
  const baseRef = useRef<ISeriesApi<"Baseline"> | null>(null);
  const volRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const volPaneRef = useRef<ReturnType<IChartApi["addPane"]> | null>(null);
  const overlayRefs = useRef<ISeriesApi<"Line">[]>([]);
  const compareRefs = useRef<ISeriesApi<"Line">[]>([]);
  const priceLinesRef = useRef<Array<ReturnType<ISeriesApi<"Candlestick">["createPriceLine"]>>>([]);
  const barsRef = useRef<Bar[]>([]);
  const fittedKeyRef = useRef("");

  // Start from the same defaults on server and client, then read the URL after
  // mount. This avoids a React hydration mismatch for ?symbol=…&resolution=….
  const [urlReady, setUrlReady] = useState(false);
  const [symbol, setSymbol] = useState(DEFAULT_SYMBOL);
  const [resolution, setResolution] = useState("1D");
  const [adjust, setAdjust] = useState<"adj" | "unadj">("unadj");
  const [chartType, setChartType] = useState<ChartType>("candles");
  const [lineWidth, setLineWidth] = useState<1 | 2 | 3>(2);
  const [indicators, setIndicators] = useState<IndicatorConfig[]>([]);
  const [compare, setCompare] = useState<CompareItem[]>([]);
  const [compareNormalized, setCompareNormalized] = useState(true);
  const [compareSeries, setCompareSeries] = useState<CompareSeries[]>([]);
  const [drawings, setDrawings] = useState<Drawing[]>([]);
  const drawingsKey = `ax-chart-drawings-${symbol}-${resolution}`;
  const drawingsLoadedRef = useRef(false);
  // Load drawings for the active symbol/timeframe.
  useEffect(() => {
    drawingsLoadedRef.current = false;
    const saved = loadJson<Drawing[]>(drawingsKey, []);
    setDrawings(Array.isArray(saved) ? saved : []);
    drawingsLoadedRef.current = true;
  }, [drawingsKey]);
  // Persist drawings for the active symbol/timeframe.
  useEffect(() => {
    if (!drawingsLoadedRef.current) return;
    saveJson(drawingsKey, drawings);
  }, [drawings, drawingsKey]);
  const [settings, setSettings] = useState<ChartSettings>(DEFAULT_SETTINGS);
  const [settingsReady, setSettingsReady] = useState(false);
  const [layouts, setLayouts] = useState<SavedLayout[]>([]);
  const [currentLayoutName, setCurrentLayoutName] = useState("");

  const [bars, setBars] = useState<Bar[]>([]);
  const [loading, setLoading] = useState(true);
  const [empty, setEmpty] = useState(false);
  const [tick, setTick] = useState(0);
  const [legend, setLegend] = useState<(Bar & { prev: number | null }) | null>(null);
  const [meta, setMeta] = useState<SymRow | null>(null);

  const [tool, setTool] = useState<"cursor" | "trend" | "hline" | "rect" | "fib">("cursor");
  const [pending, setPending] = useState<Anchor | null>(null);
  const [drawColor, setDrawColor] = useState(DRAW_COLORS[0]);
  const [drawTick, setDrawTick] = useState(0);
  const [logicalRange, setLogicalRange] = useState<LogicalRange | null>(null);

  const [replay, setReplay] = useState<ReplayState>({ active: false, index: 0, playing: false, speed: 1 });
  const [alertPrefill, setAlertPrefill] = useState<{ alert_type: "price" | "signal"; signal_name?: string } | null>(null);

  // Undo / redo history
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const pastRef = useRef<Snapshot[]>([]);
  const futureRef = useRef<Snapshot[]>([]);
  const snapRef = useRef<Snapshot>({ drawings: [], indicators: [], compare: [] });
  snapRef.current = { drawings, indicators, compare };

  const liveRef = useRef({ tool, pending, drawColor, settings, chartType });
  liveRef.current = { tool, pending, drawColor, settings, chartType };

  const isIntraday = isIntradayRes(resolution);
  const lastBar = legend;
  const change = lastBar && lastBar.prev != null ? lastBar.c - lastBar.prev : null;
  const changePct = change != null && lastBar?.prev ? (change / lastBar.prev) * 100 : null;
  const up = (change ?? 0) >= 0;

  /* ───────────── history helpers ───────────── */
  const syncHistory = () => {
    setCanUndo(pastRef.current.length > 0);
    setCanRedo(futureRef.current.length > 0);
  };
  const pushHistory = () => {
    pastRef.current = [...pastRef.current.slice(-49), snapRef.current];
    futureRef.current = [];
    syncHistory();
  };
  const undo = () => {
    const prev = pastRef.current.pop();
    if (!prev) return;
    futureRef.current = [...futureRef.current, snapRef.current];
    setDrawings(prev.drawings);
    setIndicators(prev.indicators);
    setCompare(prev.compare);
    syncHistory();
  };
  const redo = () => {
    const next = futureRef.current.pop();
    if (!next) return;
    pastRef.current = [...pastRef.current, snapRef.current];
    setDrawings(next.drawings);
    setIndicators(next.indicators);
    setCompare(next.compare);
    syncHistory();
  };
  const commitDrawings = (next: Drawing[]) => { pushHistory(); setDrawings(next); };
  const commitIndicators = (next: IndicatorConfig[]) => { pushHistory(); setIndicators(next); };
  const commitCompare = (next: CompareItem[]) => { pushHistory(); setCompare(next); };

  /* ───────────── load persisted state ───────────── */
  useEffect(() => {
    const saved = loadJson<Partial<ChartSettings>>(LS.settings, {});
    setSettings({ ...DEFAULT_SETTINGS, ...saved });
    setLayouts(loadJson<SavedLayout[]>(LS.layouts, []));
    setSettingsReady(true);
  }, []);

  useEffect(() => {
    if (!settingsReady) return;
    saveJson(LS.settings, settings);
  }, [settings, settingsReady]);

  useEffect(() => { if (settingsReady) saveJson(LS.layouts, layouts); }, [layouts, settingsReady]);

  /* ───────────── chart init ───────────── */
  useEffect(() => {
    if (!wrapRef.current) return;
    const chart = createChart(wrapRef.current, {
      width: wrapRef.current.clientWidth || 320,
      height: wrapRef.current.clientHeight || 320,
      layout: { background: { color: "#0a142c" }, textColor: "#b9c6e6", fontSize: 11, attributionLogo: false },
      grid: { vertLines: { color: "rgba(120, 160, 255, 0.12)" }, horzLines: { color: "rgba(120, 160, 255, 0.12)" } },
      rightPriceScale: { borderColor: "#e5e7eb", minimumWidth: 68 },
      timeScale: { borderColor: "#e5e7eb", timeVisible: false, secondsVisible: false, rightOffset: 6 },
      crosshair: { vertLine: { color: "#9ca3af", width: 1, style: 3, labelBackgroundColor: "#4b5563" }, horzLine: { color: "#9ca3af", width: 1, style: 3, labelBackgroundColor: "#4b5563" } },
    });
    chartRef.current = chart;

    const candle = chart.addSeries(CandlestickSeries, { upColor: UP, downColor: DOWN, borderUpColor: UP, borderDownColor: DOWN, wickUpColor: UP, wickDownColor: DOWN });
    const bar = chart.addSeries(BarSeries, { upColor: UP, downColor: DOWN, thinBars: false, visible: false });
    const line = chart.addSeries(LineSeries, { color: "#2962ff", lineWidth: 2, visible: false });
    const area = chart.addSeries(AreaSeries, { lineColor: "#2962ff", topColor: "rgba(41,98,255,0.25)", bottomColor: "rgba(41,98,255,0.02)", lineWidth: 2, visible: false });
    const base = chart.addSeries(BaselineSeries, { baseValue: { type: "price", price: 0 }, topLineColor: "#00b33c", topFillColor1: "rgba(0,179,60,0.25)", topFillColor2: "rgba(0,179,60,0.02)", bottomLineColor: "#e60000", bottomFillColor1: "rgba(230,0,0,0.02)", bottomFillColor2: "rgba(230,0,0,0.25)", lineWidth: 2, visible: false });
    // Volume lives in its own pane below the candles, so it never overlaps them.
    const volPane = chart.addPane();
    volPane.setHeight(Math.round((wrapRef.current?.clientHeight || 320) * 0.22));
    const vol = volPane.addSeries(HistogramSeries, { priceFormat: { type: "volume" }, lastValueVisible: false, priceLineVisible: false });
    volPaneRef.current = volPane;

    candleRef.current = candle;
    barRef.current = bar;
    lineRef.current = line;
    areaRef.current = area;
    baseRef.current = base;
    volRef.current = vol;

    // Legend updates only when the hovered bar changes (not every pixel move),
    // so the chart does not re-render on every mouse/touch move.
    let lastLegendKey = "";
    const onMove = (param: MouseEventParams) => {
      const list = barsRef.current;
      if (!param.time || param.point === undefined) {
        if (lastLegendKey === "last") return;
        lastLegendKey = "last";
        const last = list[list.length - 1];
        setLegend(last ? { ...last, prev: list.length > 1 ? list[list.length - 2].c : null } : null);
        return;
      }
      const t = param.time as number;
      if (String(t) === lastLegendKey) return;
      const i = list.findIndex((b) => b.t === t);
      if (i < 0) return;
      lastLegendKey = String(t);
      setLegend({ ...list[i], prev: i > 0 ? list[i - 1].c : null });
    };
    chart.subscribeCrosshairMove(onMove);

    const onClick = (param: MouseEventParams) => {
      const lv = liveRef.current;
      if (lv.tool === "cursor" || lv.settings.lockDrawings || !lv.settings.showDrawings) return;
      if (!param.point || !param.time) return;
      const price = candle.coordinateToPrice(param.point.y);
      if (price == null) return;
      const time = param.time as number;
      if (lv.tool === "hline") {
        pushHistory();
        setDrawings((d) => [...d, { id: `d-${Date.now()}`, tool: "hline", t1: time, p1: price, color: lv.drawColor, visible: true, locked: false }]);
        return;
      }
      if (!lv.pending) { setPending({ time, price }); return; }
      pushHistory();
      setDrawings((d) => [...d, { id: `d-${Date.now()}`, tool: lv.tool, t1: lv.pending!.time, p1: lv.pending!.price, t2: time, p2: price, color: lv.drawColor, visible: true, locked: false }]);
      setPending(null);
    };
    chart.subscribeClick(onClick);

    const redraw = () => setDrawTick((n) => n + 1);
    chart.timeScale().subscribeVisibleTimeRangeChange(redraw);
    chart.timeScale().subscribeVisibleLogicalRangeChange((r) => { setLogicalRange(r); setDrawTick((n) => n + 1); });
    chart.timeScale().subscribeSizeChange(redraw);
    const resizeChart = () => {
      if (!wrapRef.current) return;
      const w = wrapRef.current.clientWidth;
      const h = wrapRef.current.clientHeight;
      if (w > 0 && h > 0) chart.resize(w, h);
      const vp = volPaneRef.current;
      if (vp && h > 0) { try { vp.setHeight(Math.round(h * 0.22)); } catch { /* gone */ } }
      setDrawTick((n) => n + 1);
    };
    const ro = new ResizeObserver(resizeChart);
    ro.observe(wrapRef.current);
    resizeChart();

    return () => {
      ro.disconnect();
      chart.unsubscribeCrosshairMove(onMove);
      chart.unsubscribeClick(onClick);
      chart.remove();
      chartRef.current = null;
      candleRef.current = null; barRef.current = null; lineRef.current = null; areaRef.current = null; baseRef.current = null;       volRef.current = null;
      volPaneRef.current = null;
      overlayRefs.current = []; compareRefs.current = []; priceLinesRef.current = [];
    };
  }, []);

  /* ───────────── URL read/sync + live tick ───────────── */
  useEffect(() => {
    const u = readUrl();
    setSymbol(u.symbol);
    setResolution(u.resolution);
    setUrlReady(true);
  }, []);

  useEffect(() => {
    if (!urlReady) return;
    const p = new URLSearchParams(window.location.search);
    p.set("symbol", ticker(symbol));
    p.set("resolution", resolution);
    window.history.replaceState(null, "", `${window.location.pathname}?${p.toString()}`);
  }, [symbol, resolution, urlReady]);

  useEffect(() => {
    const delay = isIntraday ? 5_000 : 60_000;
    const id = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      setTick((n) => n + 1);
    }, delay);
    // Reconnect / tab return: run one light sync (cached data stays visible).
    const onOnline = () => setTick((n) => n + 1);
    const onVisible = () => { if (document.visibilityState === "visible" && isNepseRegularSession()) setTick((n) => n + 1); };
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(id);
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [isIntraday]);

  useEffect(() => {
    if (!urlReady) return;
    let alive = true;
    fetch(`/api/chart/udf/symbols?symbol=${encodeURIComponent(symbol === DEFAULT_SYMBOL ? "NEPSE" : symbol)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (alive) setMeta(j && !j.s ? (j as SymRow) : null); })
      .catch(() => undefined);
    return () => { alive = false; };
  }, [symbol, urlReady]);

  /* ───────────── load history (local-first: memory -> IndexedDB -> network) ───────────── */
  useEffect(() => {
    if (!urlReady) return;
    let alive = true;
    const ctrl = new AbortController();
    const now = Math.floor(Date.now() / 1000);
    const from = isIntraday ? now - 60 * 86400 : 0;
    const cb = isIntraday ? "" : "&countback=1500";
    const url = `/api/chart/udf/history?symbol=${encodeURIComponent(symbol)}&resolution=${resolution}&from=${from}&to=${now + 86400}&adjust=${adjust}${cb}`;
    const idbKey = chartCacheKey(symbol, resolution, adjust);

    const apply = (j: UdfResp) => {
      const list = mapPayload(j);
      if (!list || !list.length) return false;
      // Skip state update if data identical (avoids re-render / flicker).
      const prev = barsRef.current;
      const same = prev.length === list.length && prev.length > 0
        && prev[0].t === list[0].t && prev[0].c === list[0].c
        && prev[prev.length - 1].t === list[list.length - 1].t && prev[prev.length - 1].c === list[list.length - 1].c;
      if (!same) {
        barsRef.current = list;
        setBars(list);
        setLegend({ ...list[list.length - 1], prev: list.length > 1 ? list[list.length - 2].c : null });
      }
      setEmpty(false);
      return true;
    };

    // Background sync: fetch fresh data, merge/apply, persist to IndexedDB.
    // Never clears valid data on failure.
    const syncFromNetwork = async () => {
      try {
        const j = await fetchHistoryCached(url, ctrl.signal);
        if (!alive) return;
        if (j && j.s === "ok" && j.t?.length) {
          if (apply(j)) void writeChartCache(idbKey, j);
        } else if (!barsRef.current.length) {
          setBars([]); setLegend(null); setEmpty(true);
        }
      } catch {
        if (alive && !barsRef.current.length) setEmpty(true);
      }
      if (alive) setLoading(false);
    };

    (async () => {
      // STEP 1: fresh in-memory cache -> instant render.
      const mem = HIST_CACHE.get(chartHistKey(url));
      if (mem && Date.now() - mem.ts < histTtlMs(url) && mem.data.t?.length) {
        apply(mem.data);
        setLoading(false);
        void syncFromNetwork();
        return;
      }

      // STEP 2: IndexedDB -> instant render before the backend answers.
      let local: UdfResp | null = null;
      try { local = await readChartCache(idbKey); } catch { local = null; }
      if (!alive) return;
      if (local && local.t?.length) {
        apply(local);
        setLoading(false);
        void syncFromNetwork();
        return;
      }

      // STEP 3: no local data -> show loading and fetch.
      setLoading(true);
      setEmpty(false);
      await syncFromNetwork();
    })();

    return () => { alive = false; ctrl.abort(); };
  }, [symbol, resolution, adjust, tick, urlReady]);

  useEffect(() => { setReplay({ active: false, index: 0, playing: false, speed: 1 }); setPending(null); }, [symbol, resolution]);

  const displayBars = useMemo(() => {
    if (!replay.active) return bars;
    return bars.slice(0, Math.max(1, Math.min(bars.length, replay.index + 1)));
  }, [bars, replay.active, replay.index]);

  /* ───────────── compare data ───────────── */
  useEffect(() => {
    let alive = true;
    if (!compare.length) { setCompareSeries([]); return; }
    const now = Math.floor(Date.now() / 1000);
    const from = isIntraday ? now - 60 * 86400 : 0;
    Promise.all(compare.slice(0, 4).map(async (c): Promise<CompareSeries | null> => {
      try {
        const r = await fetch(`/api/chart/udf/history?symbol=${encodeURIComponent(c.symbol)}&resolution=${resolution}&from=${from}&to=${now + 86400}&adjust=${adjust}`, { cache: "no-store" });
        const j = (await r.json()) as UdfResp;
        if (!r.ok || j.s !== "ok" || !j.t?.length || !j.c?.length) return null;
        const pts = j.t.map((t, i) => ({ t, c: j.c![i] })).filter((p) => Number.isFinite(p.c) && p.c > 0);
        if (!pts.length) return null;
        return { symbol: c.symbol, color: c.color, points: pts, base: pts[0].c };
      } catch { return null; }
    })).then((rows) => { if (alive) setCompareSeries(rows.filter((x): x is CompareSeries => x !== null)); });
    return () => { alive = false; };
  }, [compare, resolution, isIntraday, tick]);

  /* ───────────── main series + overlays + drawings ───────────── */
  useEffect(() => {
    const chart = chartRef.current;
    const candle = candleRef.current, bar = barRef.current, line = lineRef.current, area = areaRef.current, base = baseRef.current, vol = volRef.current;
    if (!chart || !candle || !bar || !line || !area || !base || !vol) return;

    const list = displayBars;
    barsRef.current = list;
    const ts = (t: number) => t as UTCTimestamp;

    // Chart type series
    const type = chartType;
    const hList = type === "heikin" ? heikinAshi(list) : list;
    candle.applyOptions({ visible: type === "candles" || type === "heikin" });
    bar.applyOptions({ visible: type === "bars" });
    line.applyOptions({ visible: type === "line", lineWidth });
    area.applyOptions({ visible: type === "area", lineWidth });
    base.applyOptions({ visible: type === "baseline", lineWidth });

    candle.setData(hList.map((b) => ({ time: ts(b.t), open: b.o, high: b.h, low: b.l, close: b.c })));
    bar.setData(list.map((b) => ({ time: ts(b.t), open: b.o, high: b.h, low: b.l, close: b.c })));
    line.setData(list.map((b) => ({ time: ts(b.t), value: b.c })));
    area.setData(list.map((b) => ({ time: ts(b.t), value: b.c })));
    base.setData(list.map((b) => ({ time: ts(b.t), value: b.c })));
    if (type === "baseline" && list.length) {
      base.applyOptions({ baseValue: { type: "price", price: list[0].c } });
    }

    // Volume
    if (list.some((b) => b.v != null && b.v > 0)) {
      vol.setData(list.filter((b) => b.v != null && b.v > 0).map((b) => ({ time: ts(b.t), value: b.v as number, color: b.c >= b.o ? "rgba(0,204,68,0.45)" : "rgba(230,0,0,0.45)" })));
    } else vol.setData([]);

    chart.timeScale().applyOptions({ timeVisible: isIntraday, secondsVisible: false });
    const key = `${symbol}|${resolution}`;
    if (fittedKeyRef.current !== key) {
      fittedKeyRef.current = key;
      // Default view: show only the last ~7 months (≈150 trading bars) so the
      // chart is not cramped; the rest is reachable by panning left.
      if (!isIntraday && list.length > 150) {
        const fromIdx = Math.max(0, list.length - 150);
        try {
          chart.timeScale().setVisibleRange({ from: list[fromIdx].t as UTCTimestamp, to: list[list.length - 1].t as UTCTimestamp });
        } catch { chart.timeScale().fitContent(); }
      } else {
        chart.timeScale().fitContent();
      }
    }

    // Remove old overlays, compare lines and price lines
    for (const s of overlayRefs.current) { try { chart.removeSeries(s); } catch { /* gone */ } }
    overlayRefs.current = [];
    for (const s of compareRefs.current) { try { chart.removeSeries(s); } catch { /* gone */ } }
    compareRefs.current = [];
    for (const pl of priceLinesRef.current) { try { candle.removePriceLine(pl); } catch { /* gone */ } }
    priceLinesRef.current = [];

    // Indicator bars (also for lower panes, computed in render below)
    const ibars: IndBar[] = list.map((b) => ({ ...b, v: b.v ?? 0 }));
    const srcBars = (source?: string): IndBar[] => {
      if (!source || source === "close") return ibars;
      const field = source === "open" ? "o" : source === "high" ? "h" : "l";
      return ibars.map((b) => ({ ...b, c: b[field] }));
    };
    const toLine = (pts: Pt[]): LineData[] => pts.filter((p) => Number.isFinite(p.value)).map((p) => ({ time: ts(p.time), value: p.value }));
    const addLine = (pts: Pt[], color: string, width: 1 | 2 | 3, dashed = false) => {
      if (!pts.length) return;
      const s = chart.addSeries(LineSeries, {
        color, lineWidth: width, priceLineVisible: false, lastValueVisible: false,
        ...(dashed ? { lineStyle: LineStyle.Dashed } : {}),
      });
      s.setData(toLine(pts));
      overlayRefs.current.push(s);
    };
    const pn = (c: IndicatorConfig, k: string, d: number) => Math.max(1, Math.round(c.params[k] ?? d));

    for (const c of indicators) {
      if (!c.visible || c.pane !== "overlay" || !list.length) continue;
      try {
        const src = srcBars(c.source);
        switch (c.key) {
          case "sma": addLine(sma(src, pn(c, "length", 20)), c.color, c.width); break;
          case "ema": addLine(ema(src, pn(c, "length", 21)), c.color, c.width); break;
          case "wma": addLine(wma(src, pn(c, "length", 20)), c.color, c.width); break;
          case "tma": addLine(tma(src, pn(c, "length", 20)), c.color, c.width); break;
          case "dma": addLine(dma(src, pn(c, "length", 20), pn(c, "displacement", 5)), c.color, c.width); break;
          case "vwap": addLine(vwap(ibars), c.color, c.width); break;
          case "supertrend": {
            const st = supertrend(ibars, pn(c, "length", 10), c.params.mult ?? 3);
            addLine(st.up, c.color, c.width);
            addLine(st.down, c.color2 ?? "#e60000", c.width);
            break;
          }
          case "ichimoku": {
            const ic = ichimoku(ibars, pn(c, "tenkan", 9), pn(c, "kijun", 26), pn(c, "senkou", 52));
            addLine(ic.tenkan, c.color, c.width);
            addLine(ic.kijun, c.color2 ?? "#e91e63", c.width);
            addLine(ic.senkouA, "#00b33c", 1, true);
            addLine(ic.senkouB, "#e60000", 1, true);
            addLine(ic.chikou, "#64748b", 1);
            break;
          }
          case "psar": addLine(psar(ibars, c.params.step ?? 0.02, c.params.max ?? 0.2), c.color, c.width); break;
          case "bb": {
            const bb = bollinger(ibars, pn(c, "length", 20), c.params.mult ?? 2);
            addLine(bb.upper, c.color, 1, true);
            addLine(bb.basis, c.color, c.width);
            addLine(bb.lower, c.color, 1, true);
            break;
          }
          case "kc": {
            const kc = keltner(ibars, pn(c, "length", 20), c.params.mult ?? 2);
            addLine(kc.upper, c.color, 1, true);
            addLine(kc.mid, c.color, c.width);
            addLine(kc.lower, c.color, 1, true);
            break;
          }
          case "dc": {
            const dc = donchian(ibars, pn(c, "length", 20));
            addLine(dc.upper, c.color, 1, true);
            addLine(dc.lower, c.color, 1, true);
            break;
          }
          case "pivot": {
            const lv = pivotLevels(ibars);
            if (lv) {
              for (const [label, price] of Object.entries(lv)) {
                priceLinesRef.current.push(candle.createPriceLine({ price, color: c.color, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: `Pivot ${label.toUpperCase()}` }));
              }
            }
            break;
          }
          case "fibauto": {
            for (const lv of autoFibLevels(ibars)) {
              priceLinesRef.current.push(candle.createPriceLine({ price: lv.price, color: c.color, lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true, title: `Fib ${lv.level}` }));
            }
            break;
          }
          default: break;
        }
      } catch { /* skip a broken indicator, never draw invented values */ }
    }

    // Compare lines
    if (compareSeries.length && list.length) {
      const byTime = new Map<number, number>();
      for (const cs of compareSeries) {
        const map = new Map(cs.points.map((p) => [p.t, p.c]));
        const data: LineData[] = [];
        for (const b of list) {
          const cv = map.get(b.t);
          if (cv == null) continue;
          byTime.clear();
          const value = compareNormalized ? ((cv - cs.base) / cs.base) * 100 : cv;
          data.push({ time: ts(b.t), value });
        }
        if (!data.length) continue;
        const s = chart.addSeries(LineSeries, {
          color: cs.color, lineWidth: 1, priceLineVisible: false, lastValueVisible: true, title: cs.symbol,
          ...(compareNormalized ? { priceScaleId: "compare" } : {}),
        });
        if (compareNormalized) s.priceScale().applyOptions({ scaleMargins: { top: 0.06, bottom: 0.24 } });
        s.setData(data);
        compareRefs.current.push(s);
      }
    }

    // Three-indicator confirmed BUY/SELL engine (DMA 10,5 + TMA 10 + Supertrend 10,1.1)
    try {
      markersRef.current?.detach();
      markersRef.current = null;
      const candleSeries = candleRef.current;
      if (candleSeries && list.length > 20) {
        const dmaPts = dma(ibars, 10, 5);
        const tmaPts = tma(ibars, 10);
        const st = supertrend(ibars, 10, 1.1);
        const dmaMap = new Map(dmaPts.map((p) => [p.time, p.value]));
        const tmaMap = new Map(tmaPts.map((p) => [p.time, p.value]));
        const upTimes = new Set(st.up.map((p) => p.time));
        const downTimes = new Set(st.down.map((p) => p.time));
        const mk: Array<{ time: UTCTimestamp; position: "belowBar" | "aboveBar"; shape: "arrowUp" | "arrowDown"; color: string; text: string; size: number }> = [];
        let lastSignal: "BUY" | "SELL" | null = null;
        // Drop last (possibly forming) candle to avoid repainting.
        const closed = list.slice(0, -1);
        for (const b of closed) {
          const d = dmaMap.get(b.t);
          const t = tmaMap.get(b.t);
          if (d == null || t == null) continue;
          const stUp = upTimes.has(b.t);
          const stDown = downTimes.has(b.t);
          const buyCond = b.c > d && b.c > t && stUp;
          const sellCond = b.c < d && b.c < t && stDown;
          if (buyCond && lastSignal !== "BUY") {
            mk.push({ time: b.t as UTCTimestamp, position: "belowBar", shape: "arrowUp", color: UP, text: "BUY", size: 1 });
            lastSignal = "BUY";
          } else if (sellCond && lastSignal !== "SELL") {
            mk.push({ time: b.t as UTCTimestamp, position: "aboveBar", shape: "arrowDown", color: DOWN, text: "SELL", size: 1 });
            lastSignal = "SELL";
          }
        }
        if (mk.length) markersRef.current = createSeriesMarkers(candleSeries, mk);
      }
    } catch { /* skip */ }

    setDrawTick((n) => n + 1);
  }, [displayBars, chartType, lineWidth, indicators, compareSeries, compareNormalized, symbol, resolution, isIntraday]);


  /* ───────────── settings application ───────────── */
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const mode = settings.scaleMode === "log" ? PriceScaleMode.Logarithmic
      : settings.scaleMode === "percent" ? PriceScaleMode.Percentage
      : settings.scaleMode === "indexed100" ? PriceScaleMode.IndexedTo100
      : PriceScaleMode.Normal;
    const invert = settings.scaleMode === "reverse";
    chart.applyOptions({
      layout: { background: { color: settings.bgColor }, textColor: settings.textColor },
      grid: {
        vertLines: { color: settings.gridVisible ? settings.gridColor : "transparent", visible: settings.gridVisible },
        horzLines: { color: settings.gridVisible ? settings.gridColor : "transparent", visible: settings.gridVisible },
      },
      rightPriceScale: { visible: settings.showRightScale, borderColor: settings.borderColor },
      timeScale: { visible: settings.showTimeScale, borderColor: settings.borderColor, rightOffset: settings.rightMargin },
      crosshair: {
        vertLine: { visible: settings.crosshairMode !== "hidden", color: settings.crosshairColor },
        horzLine: { visible: settings.crosshairMode !== "hidden", color: settings.crosshairColor },
      },
    });
    for (const s of [candleRef.current, barRef.current, lineRef.current, areaRef.current, baseRef.current]) {
      if (!s) continue;
      try { s.priceScale().applyOptions({ mode, invertScale: invert }); } catch { /* series without scale */ }
    }
    void CrosshairMode;
  }, [settings, loading]);

  /* ───────────── replay playback ───────────── */
  useEffect(() => {
    if (!replay.active || !replay.playing) return;
    const id = setInterval(() => {
      setReplay((r) => {
        if (!r.active || !r.playing) return r;
        if (r.index >= bars.length - 1) return { ...r, playing: false };
        return { ...r, index: r.index + 1 };
      });
    }, Math.max(120, 1000 / replay.speed));
    return () => clearInterval(id);
  }, [replay.active, replay.playing, replay.speed, bars.length]);

  /* ───────────── panel actions ───────────── */
  const pickSymbol = useCallback((sym: string) => {
    setSymbol(canonical(sym));
    setCurrentLayoutName("");
  }, []);

  const onSettingsChange = useCallback((patch: Partial<ChartSettings>) => setSettings((s) => ({ ...s, ...patch })), []);

  const fullscreen = () => {
    const el = rootRef.current;
    if (!el) return;
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else void el.requestFullscreen?.().catch(() => undefined);
  };

  const screenshot = () => {
    const chart = chartRef.current;
    if (!chart) return;
    try {
      const canvas = chart.takeScreenshot();
      canvas.toBlob((blob) => {
        if (!blob) return;
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${ticker(symbol)}-${resolution}-${new Date().toISOString().slice(0, 10)}.png`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
      }, "image/png");
    } catch { /* screenshot failed */ }
  };

  const exportCsv = () => {
    const rows = barsRef.current;
    if (!rows.length) return;
    const head = "time_utc,open,high,low,close,volume";
    const body = rows.map((b) => [new Date(b.t * 1000).toISOString(), b.o, b.h, b.l, b.c, b.v == null ? "" : b.v].join(","));
    const blob = new Blob([[head, ...body].join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${ticker(symbol)}-${resolution}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  const resetChart = () => {
    setIndicators([]); setCompare([]); setDrawings([]); setChartType("candles"); setLineWidth(2);
    setSettings(DEFAULT_SETTINGS); setReplay({ active: false, index: 0, playing: false, speed: 1 }); setPending(null); setTool("cursor");
    pastRef.current = []; futureRef.current = []; syncHistory();
    setCurrentLayoutName("");
    chartRef.current?.timeScale().fitContent();
  };

  const goToDate = (tsSec: number) => {
    const chart = chartRef.current;
    const list = barsRef.current;
    if (!chart || !list.length) return;
    let idx = 0;
    for (let i = 0; i < list.length; i++) if (list[i].t <= tsSec) idx = i;
    const fromIdx = Math.max(0, idx - 40);
    const toIdx = Math.min(list.length - 1, idx + 40);
    try {
      chart.timeScale().setVisibleRange({ from: list[fromIdx].t as UTCTimestamp, to: list[toIdx].t as UTCTimestamp });
    } catch { /* range invalid */ }
  };

  const saveLayout = (name: string) => {
    const snapshot: SavedLayout["state"] = { symbol, resolution, chartType, indicators, compare, drawings, settings };
    const existing = layouts.find((l) => l.name.toLowerCase() === name.toLowerCase());
    if (existing) {
      setLayouts(layouts.map((l) => (l.id === existing.id ? { ...l, name, savedAt: Date.now(), state: snapshot } : l)));
    } else {
      setLayouts([...layouts, { id: `lay-${Date.now()}`, name, savedAt: Date.now(), state: snapshot }]);
    }
    setCurrentLayoutName(name);
  };

  const applyLayout = (lay: SavedLayout) => {
    const st = lay.state;
    setSymbol(canonical(st.symbol));
    setResolution(st.resolution);
    setChartType(st.chartType);
    setIndicators(st.indicators);
    setCompare(st.compare);
    setDrawings(st.drawings);
    setSettings({ ...DEFAULT_SETTINGS, ...st.settings });
    setCurrentLayoutName(lay.name);
    pastRef.current = []; futureRef.current = []; syncHistory();
    setReplay({ active: false, index: 0, playing: false, speed: 1 });
  };

  /* ───────────── drawing projection ───────────── */
  const proj = useCallback((time: number, price: number): { x: number; y: number } | null => {
    const chart = chartRef.current, series = candleRef.current;
    if (!chart || !series) return null;
    const x = chart.timeScale().timeToCoordinate(time as Time);
    const y = series.priceToCoordinate(price);
    if (x == null || y == null) return null;
    return { x, y };
  }, []);

  const lowerIndicators = indicators.filter((c) => c.pane === "lower" && c.visible);
  const indBars: IndBar[] = useMemo(() => displayBars.map((b) => ({ ...b, v: b.v ?? 0 })), [displayBars]);

  const replayStart = (tsSec: number) => {
    const list = barsRef.current;
    if (!list.length) return;
    let idx = list.findIndex((b) => b.t >= tsSec);
    if (idx < 0) idx = list.length - 1;
    idx = Math.max(0, Math.min(list.length - 1, idx));
    setReplay({ active: true, index: idx, playing: false, speed: 1 });
  };
  const replayStep = (delta: number) => {
    setReplay((r) => ({ ...r, index: Math.max(0, Math.min(bars.length - 1, r.index + delta)), playing: false }));
  };

  const showLegend = settings.showSymbolInfo || settings.showOHLC;

  return (
    <section ref={rootRef} className="mb-4 flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border bg-surface" aria-label="NEPSE Trading Chart">
      <UpperPanel
        symbol={symbol}
        meta={meta ? { description: meta.description, type: meta.type, sector: meta.sector } : null}
        resolution={resolution}
        onResolution={setResolution}
        chartType={chartType}
        onChartType={setChartType}
        lineWidth={lineWidth}
        onLineWidth={(w) => { setLineWidth(w); setSettings((s) => ({ ...s, lineWidth: w })); }}
        indicators={indicators}
        onIndicators={commitIndicators}
        alertPrefill={alertPrefill}
        alertOpenSignal={0}
        compare={compare}
        compareNormalized={compareNormalized}
        onCompare={commitCompare}
        onCompareNormalized={setCompareNormalized}
        drawings={drawings}
        onDrawings={commitDrawings}
        canUndo={canUndo}
        canRedo={canRedo}
        onUndo={undo}
        onRedo={redo}
        settings={settings}
        onSettingsChange={onSettingsChange}
        onResetSettings={() => setSettings(DEFAULT_SETTINGS)}
        layouts={layouts}
        currentLayoutName={currentLayoutName}
        onSaveLayout={saveLayout}
        onApplyLayout={applyLayout}
        onDeleteLayout={(id) => setLayouts(layouts.filter((l) => l.id !== id))}
        onRenameLayout={(id, name) => setLayouts(layouts.map((l) => (l.id === id ? { ...l, name } : l)))}
        onDuplicateLayout={(id) => {
          const src = layouts.find((l) => l.id === id);
          if (src) setLayouts([...layouts, { ...src, id: `lay-${Date.now()}`, name: `${src.name} copy`, savedAt: Date.now() }]);
        }}
        onFullscreen={fullscreen}
        onScreenshot={screenshot}
        onExportCsv={exportCsv}
        onResetChart={resetChart}
        onGoToDate={goToDate}
        onSymbol={pickSymbol}
        barsMinTs={bars.length ? bars[0].t : 0}
        barsMaxTs={bars.length ? bars[bars.length - 1].t : 0}
        barsCount={bars.length}
        replay={replay}
        onReplayStart={replayStart}
        onReplayExit={() => setReplay((r) => ({ ...r, active: false, playing: false }))}
        onReplayPlayPause={() => setReplay((r) => ({ ...r, playing: !r.playing }))}
        onReplayStep={replayStep}
        onReplaySpeed={(n) => setReplay((r) => ({ ...r, speed: n }))}
      />

      {/* Drawing toolbar + chart + lower panes */}
      <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
        <div className={`chart-toolbar flex shrink-0 flex-row flex-wrap items-center gap-0.5 border-b px-1.5 py-1 sm:flex-col sm:flex-nowrap sm:border-b-0 sm:border-r sm:px-1 sm:py-2 ${settings.theme === "dark" ? "border-slate-700 bg-[#111827]" : "border-border bg-surface-2"}`}>
          <IconBtn name="cursor" title="Cursor / Pan" active={tool === "cursor"} onClick={() => { setTool("cursor"); setPending(null); }} />
          <IconBtn name="trendLine" title="Trend line (2 clicks)" active={tool === "trend"} disabled={settings.lockDrawings || !settings.showDrawings} onClick={() => { setTool("trend"); setPending(null); }} />
          <IconBtn name="hline" title="Horizontal line (1 click)" active={tool === "hline"} disabled={settings.lockDrawings || !settings.showDrawings} onClick={() => { setTool("hline"); setPending(null); }} />
          <IconBtn name="rect" title="Rectangle (2 clicks)" active={tool === "rect"} disabled={settings.lockDrawings || !settings.showDrawings} onClick={() => { setTool("rect"); setPending(null); }} />
          <IconBtn name="fib" title="Fib retracement (2 clicks)" active={tool === "fib"} disabled={settings.lockDrawings || !settings.showDrawings} onClick={() => { setTool("fib"); setPending(null); }} />
          <span className="mx-1 h-5 w-px bg-border sm:mx-0 sm:my-1 sm:h-px sm:w-5" />
          <div className="flex flex-row items-center gap-1 sm:flex-col">
            {DRAW_COLORS.map((c) => (
              <button key={c} type="button" aria-label={`Drawing color ${c}`} title={`Color ${c}`} onClick={() => setDrawColor(c)} className={`h-3.5 w-3.5 rounded-full ring-offset-1 ${drawColor === c ? "ring-2 ring-foreground" : ""}`} style={{ background: c }} />
            ))}
          </div>
          <span className="mx-1 h-5 w-px bg-border sm:mx-0 sm:my-1 sm:h-px sm:w-5" />
          <IconBtn name="trash" title="Delete all drawings" onClick={() => { commitDrawings([]); setPending(null); }} />
          <IconBtn name="target" title="Magnet mode" active={settings.crosshairMode === "magnet"} onClick={() => setSettings((st) => ({ ...st, crosshairMode: st.crosshairMode === "magnet" ? "normal" : "magnet" }))} />
          {settings.lockDrawings && <span className="ml-1 text-[8px] font-bold text-muted sm:ml-0 sm:mt-1">LOCK</span>}
        </div>

        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex items-center gap-1 border-b border-border px-2 py-1 text-[10px]">
            <span className="text-muted font-bold">Price:</span>
            <button type="button" onClick={() => setAdjust("adj")} className={`rounded px-2 py-0.5 font-bold ${adjust === "adj" ? "bg-[#2962ff] text-white" : "text-foreground hover:bg-black/5"}`}>Adjusted</button>
            <button type="button" onClick={() => setAdjust("unadj")} className={`rounded px-2 py-0.5 font-bold ${adjust === "unadj" ? "bg-[#2962ff] text-white" : "text-foreground hover:bg-black/5"}`}>Unadjusted</button>
          </div>
          {/* Legend sits above the chart so it never covers candles */}
          {showLegend && (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 border-b border-border px-2 py-1 text-[10px] sm:text-[11px]" style={{ color: settings.textColor }}>
              <LegendContent
                symbol={symbol} description={meta?.description} resolution={resolution} legend={legend}
                showSymbolInfo={settings.showSymbolInfo} showOHLC={settings.showOHLC} showVolumeValue={settings.showVolumeValue}
                showIndicatorLegend={settings.showIndicatorLegend} indicators={indicators} compareSeries={compareSeries} compareNormalized={compareNormalized}
                change={change} changePct={changePct} up={up}
              />
            </div>
          )}
          <div className="relative flex-1 min-h-[320px] w-full">
            <div ref={wrapRef} className="h-full w-full" />

            {settings.watermark && (
              <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
                <span className="select-none text-2xl font-black tracking-widest opacity-[0.06] sm:text-4xl">{settings.watermark}</span>
              </div>
            )}

            {/* Drawing overlay */}
            {settings.showDrawings && (
              <svg className="pointer-events-none absolute inset-0 z-10 h-full w-full overflow-hidden">
                {(() => {
                  void drawTick;
                  const items: React.ReactNode[] = [];
                  const all: Drawing[] = [...drawings.filter((d) => d.visible)];
                  if (pending && tool !== "cursor" && tool !== "hline") {
                    all.push({ id: "pending", tool, t1: pending.time, p1: pending.price, color: drawColor, visible: true, locked: false });
                  }
                  for (const d of all) {
                    const a = proj(d.t1, d.p1);
                    if (!a) continue;
                    if (d.tool === "hline") {
                      items.push(<line key={d.id} x1={0} x2="100%" y1={a.y} y2={a.y} stroke={d.color} strokeWidth={1.5} strokeDasharray={d.id === "pending" ? "4 4" : undefined} />);
                      continue;
                    }
                    if (d.t2 == null || d.p2 == null) {
                      items.push(<circle key={`${d.id}-p`} cx={a.x} cy={a.y} r={3.5} fill={d.color} />);
                      continue;
                    }
                    const b = proj(d.t2, d.p2);
                    if (!b) continue;
                    if (d.tool === "trend") {
                      items.push(<line key={d.id} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={d.color} strokeWidth={1.5} />);
                    } else if (d.tool === "rect") {
                      items.push(<rect key={d.id} x={Math.min(a.x, b.x)} y={Math.min(a.y, b.y)} width={Math.abs(b.x - a.x)} height={Math.abs(b.y - a.y)} fill={`${d.color}18`} stroke={d.color} strokeWidth={1.5} />);
                    } else if (d.tool === "fib") {
                      const levels = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
                      const x1 = Math.min(a.x, b.x), x2 = Math.max(a.x, b.x);
                      for (const lv of levels) {
                        const y = a.y + (b.y - a.y) * lv;
                        const price = d.p1 + (d.p2 - d.p1) * lv;
                        items.push(
                          <g key={`${d.id}-${lv}`}>
                            <line x1={x1} x2={x2} y1={y} y2={y} stroke={d.color} strokeWidth={1} strokeDasharray={lv === 0 || lv === 1 ? undefined : "3 3"} />
                            <text x={x1 + 3} y={y - 2} fontSize={9} fill={d.color}>{lv} ({fmt(price)})</text>
                          </g>,
                        );
                      }
                    }
                  }
                  return items;
                })()}
              </svg>
            )}


            {loading && !bars.length && <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center text-xs text-muted">चार्ट लोड हुँदैछ…</div>}
            {!loading && empty && <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center text-xs text-muted">No data</div>}
            {tool !== "cursor" && !settings.lockDrawings && (
              <div className="pointer-events-none absolute bottom-2 left-1/2 z-20 -translate-x-1/2 rounded-full bg-black/70 px-3 py-1 text-[10px] text-white">
                {tool === "hline" ? "Click chart to place horizontal line" : pending ? "Click second point · Esc to cancel" : "Click first point · Esc to cancel"}
              </div>
            )}

            <a href="https://www.tradingview.com/lightweight-charts/" target="_blank" rel="noreferrer" className="absolute bottom-1 right-20 z-20 text-[9px] text-muted/70 hover:underline">
              TradingView Lightweight Charts™
            </a>
          </div>

          {lowerIndicators.map((cfg) => (
            <LowerPane
              key={cfg.id}
              cfg={cfg}
              bars={indBars}
              intraday={isIntraday}
              range={logicalRange}
              settings={settings}
            />
          ))}
        </div>
      </div>
    </section>
  );
}
