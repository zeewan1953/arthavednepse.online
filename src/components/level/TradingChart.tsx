"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import {
  createChart, createSeriesMarkers, CandlestickSeries, BarSeries, LineSeries, AreaSeries, BaselineSeries, HistogramSeries,
  PriceScaleMode, CrosshairMode, LineStyle,
  type IChartApi, type ISeriesApi, type MouseEventParams, type Time, type UTCTimestamp, type LineData, type LogicalRange,
} from "lightweight-charts";
import {
  sma, ema, wma, vwap, tma, dma, supertrend, ichimoku, psar, bollinger, keltner, donchian,
  pivotLevels, autoFibLevels, type Bar as IndBar, type Pt,
} from "@/lib/charting/indicators";
import { nepseTickMark, nepseTimeLabel } from "@/lib/charting/time-format";
import * as Indicators from "@/lib/charting/indicators";
import { requiresVolume } from "./chart/catalog";
import UpperPanel, { type ReplayState } from "./chart/UpperPanel";
import { type ChartRange } from "./chart/ChartBottomBar";
import { RANGE_RESOLUTION, rangeStartIndex } from "./chart/chart-range";
import LowerPane from "./chart/LowerPane";
import DrawingToolbar from "./chart/DrawingToolbar";
import DrawingHitTarget from "./chart/DrawingHitTarget";
import { Dialog } from "./chart/ui";
import { extendLine, parallelEdge, FIB_DEFAULTS, parseLevels } from "./chart/drawing-geometry";
import { loadJson, saveJson, LS } from "./chart/storage";
import { isNepseRegularSession } from "@/lib/market-hours";
import { subscribeUnifiedStream } from "@/lib/useMarketStream";
import { chartCacheKey, chartHistKey, readChartCache, writeChartCache, purgeOldCacheVersions } from "@/lib/chart-cache";
import type { SymRow } from "./chart/SymbolSearch";
import {
  DEFAULT_SETTINGS, COMPARE_COLORS, THREE_POINT_TOOLS,
  type ChartSettings, type ChartType, type CompareItem, type Drawing, type DrawingTool, type IndicatorConfig, type SavedLayout,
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

const UP = "#22c55e";
const DOWN = "#ef5350";
const DEFAULT_SYMBOL = "NEPSE INDEX";
const DEFAULT_DRAW_COLOR = "#2962ff";
const drawingId = () => `d-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
function arrowHead(a: {x: number; y: number}, b: {x: number; y: number}, size = 9): string {
  const angle = Math.atan2(b.y-a.y, b.x-a.x);
  return [b, {x: b.x-size*Math.cos(angle-0.45), y: b.y-size*Math.sin(angle-0.45)},
    {x: b.x-size*Math.cos(angle+0.45), y: b.y-size*Math.sin(angle+0.45)}].map(p => `${p.x},${p.y}`).join(" ");
}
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
      <div className="chart-legend-line">
      {showSymbolInfo && (
        <span className="chart-legend-name">{symbol === DEFAULT_SYMBOL ? "NEPAL STOCK EXCHANGE" : ticker(symbol)} · {TF_LABEL[resolution] ?? resolution} · NEPSE</span>
      )}
      {showOHLC && legend && (
        <>
          <span className="opacity-70">O <b>{fmt(legend.o)}</b></span>
          <span className="opacity-70">H <b>{fmt(legend.h)}</b></span>
          <span className="opacity-70">L <b>{fmt(legend.l)}</b></span>
          <span className="opacity-70">C <b>{fmt(legend.c)}</b></span>
          {change != null && changePct != null && (
            <span className={up ? "font-bold text-[#22c55e]" : "font-bold text-[#ef5350]"}>{up ? "+" : ""}{fmt(change)} ({up ? "+" : ""}{fmt(changePct)}%)</span>
          )}
        </>
      )}
      </div>
      {showVolumeValue && legend && legend.v != null && <div className="chart-legend-line">
        <span>Volume</span><b style={{color: legend.c >= legend.o ? "#22c55e" : "#ef5350"}}>{new Intl.NumberFormat("en", {notation: "compact", maximumFractionDigits: 2}).format(legend.v)}</b>
      </div>}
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

export default function TradingChart() {
  const clipId = "plot-" + useId().replace(/[^a-zA-Z0-9_-]/g, "");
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
  const overlayRefs = useRef<ISeriesApi<"Line">[]>([]);
  const compareRefs = useRef<ISeriesApi<"Line">[]>([]);
  const priceLinesRef = useRef<Array<ReturnType<ISeriesApi<"Candlestick">["createPriceLine"]>>>([]);
  const barsRef = useRef<Bar[]>([]);
  const fittedKeyRef = useRef("");
  const loadedKeyRef = useRef("");
  const rangeRequestRef = useRef<{ range: ChartRange; symbol: string; resolution: string } | null>(null);
  const rangeSequenceRef = useRef(0);
  const [rangeVersion, setRangeVersion] = useState(0);

  // Start from the same defaults on server and client, then read the URL after
  // mount. This avoids a React hydration mismatch for ?symbol=…&resolution=….
  const [urlReady, setUrlReady] = useState(false);
  const [symbol, setSymbol] = useState(DEFAULT_SYMBOL);
  const [resolution, setResolution] = useState("1D");
  const [adjust, setAdjust] = useState<"adj" | "unadj">("adj");
  const [autoScale, setAutoScale] = useState(true);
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

  const [tool, setTool] = useState<DrawingTool>("cursor");
  const [pending, setPending] = useState<Anchor | null>(null);
  const [channelBase, setChannelBase] = useState<Anchor | null>(null);
  const [preview, setPreview] = useState<Anchor | null>(null);
  const [textAnchor, setTextAnchor] = useState<Anchor | null>(null);
  const [drawingText, setDrawingText] = useState("");
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [fibSettings, setFibSettings] = useState<null | { levels: string; labels: boolean; left: boolean; right: boolean; reverse: boolean }>(null);
  const [selectedDrawing, setSelectedDrawing] = useState<string | null>(null);
  const dragRef = useRef<null | { drawing: Drawing; x: number; y: number; logical: number; price: number;
    handle: number; pointer: number; moved: boolean }>(null);
  const [drawColor, setDrawColor] = useState(DEFAULT_DRAW_COLOR);
  const [drawWidth, setDrawWidth] = useState(2);
  const [stayDrawing, setStayDrawing] = useState(false);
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

  const liveRef = useRef({ tool, pending, channelBase, drawColor, drawWidth, stayDrawing, settings, chartType });
  liveRef.current = { tool, pending, channelBase, drawColor, drawWidth, stayDrawing, settings, chartType };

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
    const oldPalette = (saved.bgColor === "#0a142c" && saved.textColor === "#b9c6e6") ||
      (saved.theme === "dark" && saved.bgColor === "#131722" && saved.textColor === "#d1d4dc");
    setSettings({ ...DEFAULT_SETTINGS, ...saved, ...(oldPalette ? {
      theme: DEFAULT_SETTINGS.theme, bgColor: DEFAULT_SETTINGS.bgColor, textColor: DEFAULT_SETTINGS.textColor,
      gridColor: DEFAULT_SETTINGS.gridColor, borderColor: DEFAULT_SETTINGS.borderColor,
      crosshairColor: DEFAULT_SETTINGS.crosshairColor,
    } : {}) });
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
      localization: { timeFormatter: (time: Time) => nepseTimeLabel(time, true) },
      width: wrapRef.current.clientWidth || 320,
      height: wrapRef.current.clientHeight || 320,
      layout: { background: { color: "#ffffff" }, textColor: "#131722", fontSize: 12, attributionLogo: false },
      grid: { vertLines: { color: "#f0f1f3" }, horzLines: { color: "#f0f1f3" } },
      rightPriceScale: { borderColor: "#e0e3eb", minimumWidth: 68 },
      timeScale: { tickMarkFormatter: nepseTickMark, borderColor: "#e0e3eb", timeVisible: false, secondsVisible: false, rightOffset: 6 },
      crosshair: { vertLine: { color: "#9ca3af", width: 1, style: 3, labelBackgroundColor: "#4b5563" }, horzLine: { color: "#9ca3af", width: 1, style: 3, labelBackgroundColor: "#4b5563" } },
    });
    chartRef.current = chart;

    const candle = chart.addSeries(CandlestickSeries, { upColor: "#00FF00", downColor: "#FF0033", borderUpColor: "#00FF00", borderDownColor: "#FF0033", wickUpColor: "#00FF00", wickDownColor: "#FF0033" });
    const bar = chart.addSeries(BarSeries, { upColor: UP, downColor: DOWN, thinBars: false, visible: false });
    const line = chart.addSeries(LineSeries, { color: "#2962ff", lineWidth: 2, visible: false });
    const area = chart.addSeries(AreaSeries, { lineColor: "#2962ff", topColor: "rgba(41,98,255,0.25)", bottomColor: "rgba(41,98,255,0.02)", lineWidth: 2, visible: false });
    const base = chart.addSeries(BaselineSeries, { baseValue: { type: "price", price: 0 }, topLineColor: "#22c55e", topFillColor1: "rgba(34,197,94,0.25)", topFillColor2: "rgba(34,197,94,0.02)", bottomLineColor: "#ef5350", bottomFillColor1: "rgba(239,83,80,0.02)", bottomFillColor2: "rgba(239,83,80,0.25)", lineWidth: 2, visible: false });
    // A separate scale keeps volume at the bottom of the price pane.
    const vol = chart.addSeries(HistogramSeries, { priceScaleId: "volume", priceFormat: { type: "volume" }, lastValueVisible: false, priceLineVisible: false });
    vol.priceScale().applyOptions({ visible: false, scaleMargins: { top: 0.8, bottom: 0 } });

    candleRef.current = candle;
    barRef.current = bar;
    lineRef.current = line;
    areaRef.current = area;
    baseRef.current = base;
    volRef.current = vol;

    const anchorAt = (param: MouseEventParams): Anchor | null => {
      if (!param.point || typeof param.time !== "number") return null;
      const price = candle.coordinateToPrice(param.point.y);
      if (price == null) return null;
      const time = param.time;
      if (liveRef.current.settings.crosshairMode === "magnet") {
        const b = barsRef.current.find(row => row.t === time);
        if (b) {
          const nearest = [b.o, b.h, b.l, b.c].reduce((a, v) => Math.abs(v - price) < Math.abs(a - price) ? v : a);
          return { time, price: nearest };
        }
      }
      return { time, price };
    };

    // Legend updates only when the hovered bar changes (not every pixel move),
    // so the chart does not re-render on every mouse/touch move.
    let lastLegendKey = "";
    const onMove = (param: MouseEventParams) => {
      if (liveRef.current.pending && liveRef.current.tool !== "cursor") setPreview(anchorAt(param));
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
      if (lv.tool === "cursor") { setSelectedDrawing(null); return; }
      if (lv.settings.lockDrawings || !lv.settings.showDrawings) return;
      const point = anchorAt(param);
      if (!point) return;
      const { time, price } = point;
      const finish = () => {
        setPending(null); setChannelBase(null); setPreview(null);
        if (!lv.stayDrawing) setTool("cursor");
      };
      const base = { id: drawingId(), tool: lv.tool, color: lv.drawColor, width: lv.drawWidth, visible: true, locked: false,
        ...(lv.tool === "fib" ? { reverse: false } : {}) };
      if (lv.tool === "text") { setEditingTextId(null); setDrawingText(""); setTextAnchor(point); return; }
      if (["hline", "hray", "vline", "cross", "priceLabel"].includes(lv.tool)) {
        pushHistory();
        setDrawings((d) => [...d, { ...base, t1: time, p1: price }]);
        finish();
        return;
      }
      if (!lv.pending) { setPending({ time, price }); return; }
      if (THREE_POINT_TOOLS.includes(lv.tool) && !lv.channelBase) { setChannelBase(point); return; }
      pushHistory();
      const first = lv.pending;
      const second = lv.channelBase;
      setDrawings((d) => [...d, { ...base, t1: first.time, p1: first.price,
        t2: second?.time ?? time, p2: second?.price ?? price,
        ...(second ? { t3: time, p3: price } : {}) }]);
      finish();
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
    // Intraday: 5s. Daily during the live session: 15s so today's candle keeps
    // moving. Daily outside the session: 60s (nothing new is being written).
    const id = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      if (isIntraday) setTick((n) => n + 1);
      else if (isNepseRegularSession()) setTick((n) => n + 1);
    }, 5_000);
    const slow = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      if (!isIntraday && !isNepseRegularSession()) setTick((n) => n + 1);
    }, 60_000);
    // Reconnect / tab return: run one light sync (cached data stays visible).
    const onOnline = () => setTick((n) => n + 1);
    const onVisible = () => { if (document.visibilityState === "visible" && isNepseRegularSession()) setTick((n) => n + 1); };
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(id);
      clearInterval(slow);
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [isIntraday]);

  /* ───────────── live price from the shared stream ─────────────
   * The socket already carries the merged board for the whole app. Using it
   * here moves the forming candle on every tick, while the 5s history poll
   * still brings the real volume and the final close.
   */
  useEffect(() => {
    if (!urlReady) return;
    const rowKey = ticker(symbol);
    return subscribeUnifiedStream((state) => {
      if (document.visibilityState !== "visible") return;
      if (!isNepseRegularSession()) return;
      if (!state.connected || state.rows.size === 0) return;
      if (state.restoredFromCache) return;
      const ltp = state.rows.get(rowKey)?.ltp;
      if (ltp == null || !Number.isFinite(ltp) || ltp <= 0) return;
      const list = barsRef.current;
      const last = list[list.length - 1];
      if (!last) return;
      const next: Bar = { ...last, h: Math.max(last.h, ltp), l: Math.min(last.l, ltp), c: ltp };
      if (next.c === last.c && next.h === last.h && next.l === last.l) return;
      const out = [...list.slice(0, -1), next];
      barsRef.current = out;
      setBars(out);
      setLegend((cur) => (cur && cur.t === last.t ? { ...next, prev: cur.prev } : cur));
    });
  }, [symbol, urlReady]);

  useEffect(() => {
    if (!urlReady) return;
    let alive = true;
    fetch(`/api/chart/udf/symbols?symbol=${encodeURIComponent(symbol === DEFAULT_SYMBOL ? "NEPSE" : symbol)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (alive) setMeta(j && !j.s ? (j as SymRow) : null); })
      .catch(() => undefined);
    return () => { alive = false; };
  }, [symbol, urlReady]);

  useLayoutEffect(() => {
    barsRef.current = [];
    fittedKeyRef.current = "";
    loadedKeyRef.current = "";
    setBars([]);
    setLegend(null);
    setEmpty(false);
    setLoading(true);
  }, [symbol, resolution, adjust]);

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
      loadedKeyRef.current = `${symbol}|${resolution}|${adjust}`;
      // Skip state update if data identical (avoids re-render / flicker).
      const prev = barsRef.current;
      const same = prev.length === list.length && prev.length > 0 &&
        prev.every((b, i) => {
          const n = list[i];
          return b.t === n.t && b.o === n.o && b.h === n.h && b.l === n.l && b.c === n.c && b.v === n.v;
        });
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

  useEffect(() => {
    setReplay({ active: false, index: 0, playing: false, speed: 1 });
    setPending(null); setChannelBase(null); setPreview(null); setTextAnchor(null); setTool("cursor");
    setSelectedDrawing(null); setEditingTextId(null); dragRef.current = null;
  }, [symbol, resolution]);

  const closeText = useCallback(() => {
    setTextAnchor(null); setDrawingText(""); setEditingTextId(null);
    if (!stayDrawing) setTool("cursor");
  }, [stayDrawing]);
  const closeFibSettings = useCallback(() => setFibSettings(null), []);
  const saveText = () => {
    if (!textAnchor || !drawingText.trim()) return;
    const value = drawingText.trim().slice(0, 120);
    if (editingTextId) commitDrawings(drawings.map(d => d.id === editingTextId ? { ...d, text: value } : d));
    else commitDrawings([...drawings, { id: drawingId(), tool: "text", t1: textAnchor.time, p1: textAnchor.price,
      text: value, color: drawColor, width: drawWidth, visible: true, locked: false }]);
    closeText();
  };

  useEffect(() => {
    const cancel = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || textAnchor) return;
      setTool("cursor"); setPending(null); setChannelBase(null); setPreview(null);
    };
    window.addEventListener("keydown", cancel);
    return () => window.removeEventListener("keydown", cancel);
  }, [textAnchor]);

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
      vol.setData(list.filter((b) => b.v != null && b.v > 0).map((b) => ({ time: ts(b.t), value: b.v as number, color: b.c >= b.o ? "rgba(34,197,94,0.55)" : "rgba(239,83,80,0.55)" })));
    } else vol.setData([]);

    chart.timeScale().applyOptions({ timeVisible: isIntraday, secondsVisible: false });
    const key = `${symbol}|${resolution}`;
    if (list.length && fittedKeyRef.current !== key) {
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
    const requestedRange = rangeRequestRef.current;
    if (list.length && requestedRange && requestedRange.symbol === symbol && requestedRange.resolution === resolution &&
        loadedKeyRef.current === `${symbol}|${resolution}|${adjust}`) {
      const start = rangeStartIndex(list, requestedRange.range);
      try {
        chart.timeScale().setVisibleLogicalRange({ from: start, to: Math.max(start + 1, list.length - 1 + settings.rightMargin) });
        rangeRequestRef.current = null;
      } catch { /* The series may still be initializing. */ }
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
      if (requiresVolume(c.key) && !list.every((b) => b.v != null && b.v > 0)) continue;
      if (c.key === "vwap" && !isIntraday) continue;
      try {
        const src = srcBars(c.source);
        switch (c.key) {
          case "sma": addLine(sma(src, pn(c, "length", 20)), c.color, c.width); break;
          case "ema": addLine(ema(src, pn(c, "length", 21)), c.color, c.width); break;
          case "wma": addLine(wma(src, pn(c, "length", 20)), c.color, c.width); break;
          case "hma": addLine(Indicators.hma(src, pn(c, "length", 20)), c.color, c.width); break;
          case "dema": addLine(Indicators.dema(src, pn(c, "length", 20)), c.color, c.width); break;
          case "tema": addLine(Indicators.tema(src, pn(c, "length", 20)), c.color, c.width); break;
          case "kama": addLine(Indicators.kama(src, pn(c, "length", 10)), c.color, c.width); break;
          case "vwma": addLine(Indicators.vwma(src, pn(c, "length", 20)), c.color, c.width); break;
          case "zlema": addLine(Indicators.zlema(src, pn(c, "length", 21)), c.color, c.width); break;
          case "alma": addLine(Indicators.alma(src, pn(c, "length", 9)), c.color, c.width); break;
          case "lsma": addLine(Indicators.lsma(src, pn(c, "length", 25)), c.color, c.width); break;
          case "rma": addLine(Indicators.rma(src, pn(c, "length", 14)), c.color, c.width); break;
          case "tma": addLine(tma(src, pn(c, "length", 20)), c.color, c.width); break;
          case "dma": addLine(dma(src, pn(c, "length", 20), pn(c, "displacement", 5)), c.color, c.width); break;
          case "vwap": addLine(vwap(ibars), c.color, c.width); break;
          case "supertrend": {
            const st = supertrend(ibars, pn(c, "length", 10), c.params.mult ?? 3);
            addLine(st.up, c.color, c.width);
            addLine(st.down, c.color2 ?? "#ef5350", c.width);
            break;
          }
          case "ichimoku": {
            const ic = ichimoku(ibars, pn(c, "tenkan", 9), pn(c, "kijun", 26), pn(c, "senkou", 52));
            addLine(ic.tenkan, c.color, c.width);
            addLine(ic.kijun, c.color2 ?? "#e91e63", c.width);
            addLine(ic.senkouA, "#22c55e", 1, true);
            addLine(ic.senkouB, "#ef5350", 1, true);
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
          case "regchannel": {
            const r = Indicators.linRegChannel(src, pn(c, "length", 20), c.params.mult ?? 2);
            addLine(r.mid, c.color, c.width); addLine(r.upper, c.color, 1, true); addLine(r.lower, c.color, 1, true); break;
          }
          case "chandelier": {
            const r = Indicators.chandelierExit(ibars, pn(c, "length", 22), c.params.mult ?? 3);
            addLine(r.long, c.color, c.width); addLine(r.short, c.color2 ?? "#ef5350", c.width); break;
          }
          case "starc": {
            const r = Indicators.starcBands(src, pn(c, "length", 20), pn(c, "atr", 14), c.params.mult ?? 1);
            addLine(r.mid, c.color, c.width); addLine(r.upper, c.color, 1, true); addLine(r.lower, c.color, 1, true); break;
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
  }, [displayBars, chartType, lineWidth, indicators, compareSeries, compareNormalized, symbol, resolution, isIntraday, rangeVersion, adjust, settings.rightMargin]);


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
      localization: { timeFormatter: (time: Time) => nepseTimeLabel(time, isIntraday) },
      layout: { background: { color: settings.bgColor }, textColor: settings.textColor },
      grid: {
        vertLines: { color: settings.gridVisible ? settings.gridColor : "transparent", visible: settings.gridVisible },
        horzLines: { color: settings.gridVisible ? settings.gridColor : "transparent", visible: settings.gridVisible },
      },
      rightPriceScale: { visible: settings.showRightScale, borderColor: settings.borderColor },
      timeScale: { visible: settings.showTimeScale, borderColor: settings.borderColor, rightOffset: settings.rightMargin },
      crosshair: {
        mode: settings.crosshairMode === "magnet" ? CrosshairMode.Magnet : CrosshairMode.Normal,
        vertLine: { visible: settings.crosshairMode !== "hidden", color: settings.crosshairColor },
        horzLine: { visible: settings.crosshairMode !== "hidden", color: settings.crosshairColor },
      },
    });
    for (const s of [candleRef.current, barRef.current, lineRef.current, areaRef.current, baseRef.current]) {
      if (!s) continue;
      try { s.priceScale().applyOptions({ mode, invertScale: invert, autoScale }); } catch { /* series without scale */ }
    }
  }, [settings, loading, autoScale, isIntraday]);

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

  const applyRange = async (range: ChartRange): Promise<boolean> => {
    const chart = chartRef.current;
    const list = barsRef.current;
    if (!chart || list.length === 0) return false;
    const days = { "5y": 1825, "1y": 365, "6m": 180, "3m": 90, "1m": 30, "5d": 5, "1d": 1 }[range];
    const lastT = list[list.length - 1].t;
    const fromT = lastT - days * 86400;
    let idx = 0;
    for (let i = 0; i < list.length; i++) if (list[i].t >= fromT) { idx = i; break; }
    try {
      chart.timeScale().setVisibleRange({ from: list[idx].t as UTCTimestamp, to: lastT as UTCTimestamp });
      return true;
    } catch {
      return false;
    }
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

  const startDrawingDrag = (e: ReactPointerEvent<SVGGElement>, d: Drawing) => {
    if (e.button !== 0) return;
    e.preventDefault(); e.stopPropagation(); setSelectedDrawing(d.id);
    if (d.locked || !wrapRef.current || !chartRef.current || !candleRef.current) return;
    const r = wrapRef.current.getBoundingClientRect(), x = e.clientX-r.left, y = e.clientY-r.top;
    const logical = chartRef.current.timeScale().coordinateToLogical(x);
    const price = candleRef.current.coordinateToPrice(y);
    if (logical == null || price == null) return;
    const handle = Number((e.target as Element).getAttribute("data-handle") ?? 0);
    dragRef.current = { drawing: d, x, y, logical, price, handle, pointer: e.pointerId, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const moveDrawingDrag = (e: ReactPointerEvent<SVGGElement>) => {
    const drag = dragRef.current, chart = chartRef.current, series = candleRef.current;
    if (!drag || drag.pointer !== e.pointerId || !chart || !series || !wrapRef.current) return;
    const r = wrapRef.current.getBoundingClientRect(), x = e.clientX-r.left, y = e.clientY-r.top;
    if (!drag.moved && Math.hypot(x-drag.x, y-drag.y) < 3) return;
    const logical = chart.timeScale().coordinateToLogical(x), price = series.coordinateToPrice(y);
    if (logical == null || price == null) return;
    if (!drag.moved) { pushHistory(); drag.moved = true; }
    const shift = Math.round(logical-drag.logical), delta = price-drag.price;
    const list = barsRef.current, original = drag.drawing;
    const moveTime = (t: number) => {
      const i = list.findIndex(b => b.t === t);
      return i < 0 ? t : list[Math.max(0, Math.min(list.length-1, i+shift))].t;
    };
    const next = { ...original };
    if (!drag.handle || drag.handle === 1) { next.t1 = moveTime(original.t1); next.p1 = original.p1 + delta; }
    if ((!drag.handle || drag.handle === 2) && original.t2 != null && original.p2 != null) {
      next.t2 = moveTime(original.t2); next.p2 = original.p2 + delta;
    }
    if ((!drag.handle || drag.handle === 3) && original.t3 != null && original.p3 != null) {
      next.t3 = moveTime(original.t3); next.p3 = original.p3 + delta;
    }
    setDrawings(old => old.map(d => d.id === original.id ? next : d));
  };
  const endDrawingDrag = (e: ReactPointerEvent<SVGGElement>) => {
    if (dragRef.current?.pointer !== e.pointerId) return;
    dragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };
  const selected = drawings.find(d => d.id === selectedDrawing);
  const updateSelected = (patch: Partial<Drawing>) => {
    if (selected) commitDrawings(drawings.map(d => d.id === selected.id ? { ...d, ...patch } : d));
  };
  const removeSelected = () => {
    if (!selected || selected.locked) return;
    commitDrawings(drawings.filter(d => d.id !== selected.id)); setSelectedDrawing(null);
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelectedDrawing(null);
      const el = e.target as HTMLElement | null;
      if (!selectedDrawing || (el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName)))) return;
      if (e.key === "Delete" || e.key === "Backspace") {
        const d = drawings.find(x => x.id === selectedDrawing);
        if (d && !d.locked) { e.preventDefault(); commitDrawings(drawings.filter(x => x.id !== d.id)); setSelectedDrawing(null); }
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  const lowerIndicators = indicators.filter((c) => c.pane === "lower" && c.visible);
  const hasCompleteVolume = displayBars.length > 0 && displayBars.every((b) => b.v != null && b.v > 0);
  const unavailableIndicators = indicators.filter((c) => c.visible &&
    ((requiresVolume(c.key) && !hasCompleteVolume) || (c.key === "vwap" && !isIntraday)));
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
  const selectedPoint = selected ? proj(selected.t1, selected.p1) : null;
  const plotWidth = chartRef.current?.timeScale().width() ?? wrapRef.current?.clientWidth ?? 320;
  const plotHeight = chartRef.current?.panes()[0]?.getHeight() ?? wrapRef.current?.clientHeight ?? 320;

  return (
    <section ref={rootRef} data-chart-theme={settings.theme} style={{ backgroundColor: settings.bgColor }} className="chart-workspace relative flex min-h-0 flex-1 flex-row overflow-hidden bg-[#131722] text-[#d1d4dc]" aria-label="NEPSE Trading Chart">
      <UpperPanel
        symbol={symbol}
        adjust={adjust}
        onAdjust={setAdjust}
        autoScale={autoScale}
        onAutoScale={setAutoScale}
        meta={meta ? { description: meta.description, type: meta.type, sector: meta.sector } : null}
        resolution={resolution}
        onResolution={setResolution}
        onRange={applyRange}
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
      <div className="chart-main flex min-h-0 min-w-0 flex-1 flex-row">
        <DrawingToolbar tool={tool} onTool={t => {
          setTool(t); setPending(null); setChannelBase(null); setPreview(null); setSelectedDrawing(null);
        }} settings={settings} onSettings={onSettingsChange}
          color={drawColor} onColor={setDrawColor} width={drawWidth} onWidth={setDrawWidth}
          stay={stayDrawing} onStay={setStayDrawing} hasDrawings={drawings.length > 0}
          onDelete={() => { commitDrawings([]); setPending(null); setChannelBase(null); setPreview(null); }} />

        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="relative flex-1 min-h-0 w-full">
            {showLegend && <div className="chart-legend pointer-events-none absolute left-3 top-2 z-20 flex max-w-[95%] flex-col gap-1 text-[12px]" style={{color: settings.textColor}}>
              <LegendContent
                symbol={symbol} description={meta?.description} resolution={resolution} legend={legend}
                showSymbolInfo={settings.showSymbolInfo} showOHLC={settings.showOHLC} showVolumeValue={settings.showVolumeValue}
                showIndicatorLegend={settings.showIndicatorLegend} indicators={indicators} compareSeries={compareSeries} compareNormalized={compareNormalized}
                change={change} changePct={changePct} up={up}
              />
            </div>}

            <div ref={wrapRef} className="h-full w-full" />
            <button type="button" onClick={() => window.location.reload()} className="absolute bottom-2 right-2 z-30 rounded bg-[#2a2e39] px-2 py-1 text-[11px] text-[#d1d4dc] hover:bg-[#363a45]" title="Refresh chart">↻ Refresh</button>

            <div className="chart-watermark-text" aria-hidden="true">
              <img src="/arthaved-nepse-market-logo.webp" alt="Arthaved NEPSE" draggable={false} />
            </div>
            {settings.watermark && settings.watermark.trim().toUpperCase() !== "ARTHAVED NEPSE" && (
              <div className="chart-watermark-text chart-watermark-custom" aria-hidden="true">
                <span>{settings.watermark}</span>
              </div>
            )}

            {/* Drawing overlay */}
            {settings.showDrawings && (
              <svg className="pointer-events-none absolute inset-0 z-10 h-full w-full overflow-hidden">
                <defs><clipPath id={clipId}><rect width={plotWidth} height={plotHeight} /></clipPath></defs>
                <g clipPath={`url(#${clipId})`}>
                {(() => {
                  void drawTick;
                  const items: React.ReactNode[] = [];
                  const all: Drawing[] = [...drawings.filter((d) => d.visible)];
                  if (pending && tool !== "cursor") {
                    const end = channelBase ?? preview;
                    all.push({ id: "pending", tool, t1: pending.time, p1: pending.price,
                      t2: end?.time, p2: end?.price, t3: channelBase ? preview?.time : undefined,
                      p3: channelBase ? preview?.price : undefined, color: drawColor, width: drawWidth, visible: true, locked: false });
                  }
                  for (const d of all) {
                    const a = proj(d.t1, d.p1);
                    if (!a) continue;
                    if (d.id !== "pending" && tool === "cursor" && !settings.lockDrawings) {
                      const b = d.t2 != null && d.p2 != null ? proj(d.t2, d.p2) : null;
                      const c = d.t3 != null && d.p3 != null ? proj(d.t3, d.p3) : null;
                      items.push(<DrawingHitTarget key={`hit-${d.id}`} drawing={d} a={a} b={b} c={c}
                        extent={Math.max(wrapRef.current?.clientWidth ?? 800, wrapRef.current?.clientHeight ?? 500)*2}
                        project={proj} plotWidth={plotWidth}
                        selected={selectedDrawing === d.id} onDown={e => startDrawingDrag(e, d)}
                        onMove={moveDrawingDrag} onUp={endDrawingDrag} />);
                    }
                    const width = d.width ?? 1.5;
                    if (d.tool === "hray") {
                      items.push(<line key={d.id} x1={a.x} x2="100%" y1={a.y} y2={a.y} stroke={d.color} strokeWidth={width} />);
                      continue;
                    }
                    if (d.tool === "priceLabel") {
                      items.push(<g key={d.id}><rect x={a.x} y={a.y-12} width={72} height={24} rx={3} fill={d.color} />
                        <text x={a.x+5} y={a.y+4} fontSize={11} fill="#fff">{fmt(d.p1)}</text></g>);
                      continue;
                    }
                    if (d.tool === "hline" || d.tool === "vline" || d.tool === "cross") {
                      items.push(<g key={d.id} stroke={d.color} strokeWidth={width}>
                        {d.tool !== "vline" && <line x1={0} x2="100%" y1={a.y} y2={a.y} />}
                        {d.tool !== "hline" && <line x1={a.x} x2={a.x} y1={0} y2="100%" />}
                      </g>);
                      continue;
                    }
                    if (d.tool === "text") {
                      items.push(<text key={d.id} x={a.x} y={a.y} fill={d.color} fontSize={14} fontWeight={500}>{d.text}</text>);
                      continue;
                    }
                    if (d.t2 == null || d.p2 == null) {
                      items.push(<circle key={`${d.id}-p`} cx={a.x} cy={a.y} r={3.5} fill={d.color} />);
                      continue;
                    }
                    const b = proj(d.t2, d.p2);
                    if (!b) continue;
                    const c = d.t3 != null && d.p3 != null ? proj(d.t3, d.p3) : null;
                    const extent = Math.max(wrapRef.current?.clientWidth ?? 800, wrapRef.current?.clientHeight ?? 500) * 2;
                    if (["trend", "ray", "extended", "arrow", "infoLine", "angle"].includes(d.tool)) {
                      const [from, to] = ["ray", "extended"].includes(d.tool) ? extendLine(a, b, extent, d.tool === "extended") : [a, b];
                      const change = d.p2-d.p1, percent = d.p1 ? change/d.p1*100 : 0;
                      const angle = Math.atan2(a.y-b.y, b.x-a.x)*180/Math.PI;
                      items.push(<g key={d.id}><line x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke={d.color} strokeWidth={width} />
                        {d.tool === "arrow" && <polygon points={arrowHead(a,b)} fill={d.color} />}
                        {d.tool === "angle" && <text x={b.x+5} y={b.y-5} fill={d.color} fontSize={11}>{angle.toFixed(1)}°</text>}
                        {d.tool === "infoLine" && <text x={b.x+5} y={b.y-5} fill={d.color} fontSize={11}>
                          {fmt(change)} ({fmt(percent)}%)</text>}</g>);
                    } else if (d.tool === "channel") {
                      const [c1, c2] = c ? parallelEdge(a, b, c) : [a, b];
                      items.push(<g key={d.id}>
                        {c && <polygon points={`${a.x},${a.y} ${b.x},${b.y} ${c2.x},${c2.y} ${c1.x},${c1.y}`} fill={`${d.color}18`} />}
                        <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={d.color} strokeWidth={width} />
                        {c && <><line x1={c1.x} y1={c1.y} x2={c2.x} y2={c2.y} stroke={d.color} strokeWidth={width} />
                          <line x1={(a.x+c1.x)/2} y1={(a.y+c1.y)/2} x2={(b.x+c2.x)/2} y2={(b.y+c2.y)/2} stroke={d.color} strokeDasharray="4 4" /></>}
                      </g>);
                    } else if (d.tool === "pitchfork") {
                      const mid = c ? {x: (b.x+c.x)/2, y: (b.y+c.y)/2} : b;
                      const dx = mid.x-a.x, dy = mid.y-a.y;
                      const [, end] = extendLine(a, mid, extent, false);
                      const vx = end.x-mid.x, vy = end.y-mid.y;
                      items.push(<g key={d.id} stroke={d.color} strokeWidth={width}>
                        <line x1={a.x} y1={a.y} x2={end.x} y2={end.y} />
                        {c && <><line x1={b.x} y1={b.y} x2={b.x+dx+vx} y2={b.y+dy+vy} />
                          <line x1={c.x} y1={c.y} x2={c.x+dx+vx} y2={c.y+dy+vy} />
                          <line x1={b.x} y1={b.y} x2={c.x} y2={c.y} strokeDasharray="4 4" /></>}
                      </g>);
                    } else if (d.tool === "triangle") {
                      items.push(c ? <polygon key={d.id} points={`${a.x},${a.y} ${b.x},${b.y} ${c.x},${c.y}`}
                        fill={`${d.color}18`} stroke={d.color} strokeWidth={width} />
                        : <line key={d.id} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={d.color} strokeWidth={width} />);
                    } else if (d.tool === "fibChannel") {
                      const [edge] = c ? parallelEdge(a,b,c) : [b];
                      for (const lv of d.levels ?? FIB_DEFAULTS.fibChannel) {
                        const dx = (edge.x-a.x)*lv, dy = (edge.y-a.y)*lv;
                        items.push(<g key={`${d.id}-${lv}`}><line x1={a.x+dx} y1={a.y+dy} x2={b.x+dx} y2={b.y+dy}
                          stroke={d.color} strokeWidth={width} />{d.showLabels !== false && <text x={a.x+dx+3} y={a.y+dy-3} fill={d.color} fontSize={9}>{lv}</text>}</g>);
                      }
                    } else if (d.tool === "fibExtension") {
                      if (!c || d.p3 == null || d.t3 == null) {
                        items.push(<line key={d.id} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={d.color} strokeWidth={width} />);
                      } else for (const lv of d.levels ?? FIB_DEFAULTS.fibExtension) {
                        const price = d.p3+(d.p2-d.p1)*lv, p = proj(d.t3, price);
                        if (p) items.push(<g key={`${d.id}-${lv}`}><line x1={d.extendLeft ? 0 : c.x} x2={plotWidth} y1={p.y} y2={p.y}
                          stroke={d.color} strokeWidth={width} />{d.showLabels !== false && <text x={c.x+4} y={p.y-3} fontSize={9} fill={d.color}>{lv} ({fmt(price)})</text>}</g>);
                      }
                    } else if (d.tool === "fibTime") {
                      for (const lv of d.levels ?? FIB_DEFAULTS.fibTime) {
                        const x = a.x+(b.x-a.x)*lv;
                        items.push(<g key={`${d.id}-${lv}`}><line x1={x} x2={x} y1={0} y2="100%" stroke={d.color} strokeWidth={width} />
                          {d.showLabels !== false && <text x={x+3} y={16} fill={d.color} fontSize={10}>{lv}</text>}</g>);
                      }
                    } else if (d.tool === "fibFan") {
                      for (const lv of d.levels ?? FIB_DEFAULTS.fibFan) {
                        const [, end] = extendLine(a, {x:b.x, y:a.y+(b.y-a.y)*lv}, extent, false);
                        items.push(<g key={`${d.id}-${lv}`}><line x1={a.x} y1={a.y} x2={end.x} y2={end.y}
                          stroke={d.color} strokeWidth={width} />{d.showLabels !== false && <text x={b.x+3} y={a.y+(b.y-a.y)*lv-2} fill={d.color} fontSize={9}>{lv}</text>}</g>);
                      }
                    } else if (d.tool === "priceRange" || d.tool === "dateRange") {
                      const diff = d.p2-d.p1, pct = d.p1 ? diff/d.p1*100 : 0;
                      const list = barsRef.current, i = list.findIndex(v => v.t === d.t1), j = list.findIndex(v => v.t === d.t2);
                      const label = d.tool === "priceRange" ? `${fmt(diff)} (${fmt(pct)}%)` : `${i >= 0 && j >= 0 ? Math.abs(j-i) : "—"} bars`;
                      const x = Math.min(a.x,b.x), y = Math.min(a.y,b.y);
                      items.push(<g key={d.id}><rect x={d.tool === "priceRange" ? a.x-8 : x}
                        y={d.tool === "dateRange" ? a.y-8 : y} width={d.tool === "priceRange" ? 16 : Math.abs(b.x-a.x)}
                        height={d.tool === "dateRange" ? 16 : Math.abs(b.y-a.y)} fill={`${d.color}24`} stroke={d.color} />
                        <text x={x+4} y={y-5} fill={d.color} fontSize={11}>{label}</text></g>);
                    } else if (d.tool === "rect") {
                      items.push(<rect key={d.id} x={Math.min(a.x, b.x)} y={Math.min(a.y, b.y)} width={Math.abs(b.x - a.x)} height={Math.abs(b.y - a.y)} fill={`${d.color}18`} stroke={d.color} strokeWidth={width} />);
                    } else if (d.tool === "ellipse") {
                      items.push(<ellipse key={d.id} cx={(a.x+b.x)/2} cy={(a.y+b.y)/2} rx={Math.abs(b.x-a.x)/2}
                        ry={Math.abs(b.y-a.y)/2} fill={`${d.color}18`} stroke={d.color} strokeWidth={width} />);
                    } else if (d.tool === "fib") {
                      const levels = d.levels ?? FIB_DEFAULTS.fib;
                      const x1 = Math.min(a.x, b.x), x2 = Math.max(a.x, b.x);
                      for (const lv of levels) {
                        const price = d.reverse === false ? d.p2+(d.p1-d.p2)*lv : d.p1+(d.p2-d.p1)*lv;
                        const y = proj(d.t1, price)?.y ?? (a.y+(b.y-a.y)*lv);
                        items.push(
                          <g key={`${d.id}-${lv}`}>
                            <line x1={d.extendLeft ? 0 : x1} x2={d.extendRight ? plotWidth : x2} y1={y} y2={y} stroke={d.color} strokeWidth={width} strokeDasharray={lv === 0 || lv === 1 ? undefined : "3 3"} />
                            {d.showLabels !== false && <text x={x1 + 3} y={y - 2} fontSize={9} fill={d.color}>{lv} ({fmt(price)})</text>}
                          </g>,
                        );
                      }
                    }
                  }
                  return items;
                })()}
                </g>
              </svg>
            )}

            {selected && selectedPoint && tool === "cursor" && settings.showDrawings && !settings.lockDrawings &&
              <div className="drawing-object-bar" role="toolbar" aria-label="Selected drawing"
                style={{ left: Math.max(8, Math.min(selectedPoint.x, (wrapRef.current?.clientWidth ?? 320)-245)),
                  top: Math.max(30, Math.min(selectedPoint.y-42, (wrapRef.current?.clientHeight ?? 320)-42)) }}>
                <input type="color" aria-label="Selected drawing color" value={selected.color} disabled={selected.locked}
                  onChange={e => updateSelected({ color: e.target.value })} />
                <select aria-label="Selected drawing line width" value={selected.width ?? 1.5} disabled={selected.locked}
                  onChange={e => updateSelected({ width: Number(e.target.value) })}>
                  <option value={1}>1 px</option><option value={1.5}>1.5 px</option><option value={2}>2 px</option><option value={3}>3 px</option>
                </select>
                {FIB_DEFAULTS[selected.tool] && <button type="button" disabled={selected.locked} onClick={() =>
                  setFibSettings({ levels: (selected.levels ?? FIB_DEFAULTS[selected.tool]).join(", "),
                    labels: selected.showLabels !== false, left: !!selected.extendLeft, right: !!selected.extendRight,
                    reverse: selected.reverse ?? true })}>Levels</button>}
                {selected.tool === "text" && <button type="button" disabled={selected.locked} onClick={() => {
                  setEditingTextId(selected.id); setDrawingText(selected.text ?? "");
                  setTextAnchor({ time: selected.t1, price: selected.p1 });
                }}>Edit text</button>}
                <button type="button" onClick={() => updateSelected({ locked: !selected.locked })}>{selected.locked ? "Unlock" : "Lock"}</button>
                <button type="button" disabled={selected.locked} onClick={removeSelected}>Delete</button>
                <button type="button" aria-label="Deselect drawing" onClick={() => setSelectedDrawing(null)}>×</button>
              </div>}

            {loading && !bars.length && <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center text-xs text-muted">चार्ट लोड हुँदैछ…</div>}
            {!loading && empty && <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center text-xs text-muted">No data</div>}
            {tool !== "cursor" && !settings.lockDrawings && (
              <div className="pointer-events-none absolute bottom-2 left-1/2 z-20 -translate-x-1/2 rounded-full bg-black/70 px-3 py-1 text-[10px] text-white">
                {["hline", "vline", "cross", "text"].includes(tool) ? "Click chart to place · Esc to cancel"
                  : channelBase ? "Click channel width · Esc to cancel"
                  : pending ? "Click second point · Esc to cancel" : "Click first point · Esc to cancel"}
              </div>
            )}

            <a href="https://www.tradingview.com/lightweight-charts/" target="_blank" rel="noreferrer" className="absolute bottom-1 right-20 z-20 text-[9px] text-muted/70 hover:underline">
              TradingView Lightweight Charts™
            </a>
          </div>

          {unavailableIndicators.length > 0 && <div className="border-t border-border px-3 py-1 text-[11px] text-muted">
            {unavailableIndicators.map((c) => c.label).join(", ")} · {hasCompleteVolume ? "Use an intraday timeframe for session VWAP." : "Complete volume data unavailable."}
          </div>}
          {lowerIndicators.map((cfg) => (
            <LowerPane
              key={cfg.id}
              cfg={cfg}
              bars={requiresVolume(cfg.key) && !hasCompleteVolume ? [] : indBars}
              intraday={isIntraday}
              range={logicalRange}
              settings={settings}
            />
          ))}
        </div>
      </div>
      <Dialog open={textAnchor != null} onClose={closeText} title={editingTextId ? "Edit text" : "Add text"} width={380}>
        <form onSubmit={e => { e.preventDefault(); saveText(); }} className="drawing-text-form">
          <label htmlFor="drawing-text">Text</label>
          <input id="drawing-text" value={drawingText} onChange={e => setDrawingText(e.target.value)} maxLength={120} autoFocus />
          <button type="submit" disabled={!drawingText.trim()}>{editingTextId ? "Save" : "Add text"}</button>
        </form>
      </Dialog>
      <Dialog open={fibSettings != null} onClose={closeFibSettings} title="Fibonacci settings" width={430}>
        {fibSettings && selected && <form className="drawing-text-form" onSubmit={e => {
          e.preventDefault();
          const levels = parseLevels(fibSettings.levels);
          if (!levels) return;
          updateSelected({ levels, showLabels: fibSettings.labels, extendLeft: fibSettings.left,
            extendRight: fibSettings.right, reverse: fibSettings.reverse });
          setFibSettings(null);
        }}>
          <label htmlFor="fib-levels">Levels, separated by commas</label>
          <input id="fib-levels" value={fibSettings.levels} onChange={e => setFibSettings({...fibSettings, levels: e.target.value})} />
          {!parseLevels(fibSettings.levels) && <small role="alert">Enter up to 30 numbers between -10 and 100.</small>}
          <label><input type="checkbox" checked={fibSettings.labels} onChange={e => setFibSettings({...fibSettings, labels: e.target.checked})} /> Show labels</label>
          {["fib", "fibExtension"].includes(selected.tool) && <label><input type="checkbox" checked={fibSettings.left}
            onChange={e => setFibSettings({...fibSettings, left: e.target.checked})} /> Extend left</label>}
          {selected.tool === "fib" && <>
            <label><input type="checkbox" checked={fibSettings.right} onChange={e => setFibSettings({...fibSettings, right: e.target.checked})} /> Extend right</label>
            <label><input type="checkbox" checked={fibSettings.reverse} onChange={e => setFibSettings({...fibSettings, reverse: e.target.checked})} /> Reverse levels</label>
          </>}
          <button type="button" onClick={() => setFibSettings({...fibSettings, levels: FIB_DEFAULTS[selected.tool].join(", ")})}>Reset levels</button>
          <button type="submit" disabled={!parseLevels(fibSettings.levels)}>Save</button>
        </form>}
      </Dialog>
    </section>
  );
}
