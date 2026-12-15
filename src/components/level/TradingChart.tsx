"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  createChart,
  CandlestickSeries,
  LineSeries,
  HistogramSeries,
  type IChartApi,
  type ISeriesApi,
  type MouseEventParams,
  type Time,
  type UTCTimestamp,
  type LineData,
  type LogicalRange,
} from "lightweight-charts";
import {
  sma,
  ema,
  bollinger,
  supertrend,
  vwap,
  donchian,
  keltner,
  psar,
  rsi,
  macd,
  type Bar as IndBar,
  type Pt,
} from "@/lib/charting/indicators";

/**
 * NEPSE chart — TradingView-style layout on our own backend data.
 *
 * Data: /api/chart/udf/* (stored Turso candles). Live: poll every 60s.
 * UI: top toolbar, left drawing tools, right watchlist/details,
 * overlay indicators and an RSI/MACD sub-pane. No third-party iframe.
 */

type UdfResp = {
  s: string;
  t?: number[];
  o?: number[];
  h?: number[];
  l?: number[];
  c?: number[];
  v?: number[];
  no_volume?: boolean;
};

type Sym = { symbol: string; description: string; sector?: string | null; kind?: string; type?: string };
type Bar = { t: number; o: number; h: number; l: number; c: number; v: number | null };

const UP = "#00cc44";
const DOWN = "#e60000";
const DEFAULT_SYMBOL = "NEPSE INDEX";

const TIMEFRAMES: Array<{ id: string; label: string; intraday: boolean }> = [
  { id: "5", label: "5m", intraday: true },
  { id: "15", label: "15m", intraday: true },
  { id: "30", label: "30m", intraday: true },
  { id: "60", label: "1H", intraday: true },
  { id: "1D", label: "1D", intraday: false },
  { id: "1W", label: "1W", intraday: false },
  { id: "1M", label: "1M", intraday: false },
];

const WATCH_SYMBOLS = ["NABIL", "NICA", "ADBL", "GBIME", "SCB", "HBL", "KBL", "NTC", "UPPER", "HDL", "NHPC", "CHCL"];

type OverlayId = "vol" | "sma20" | "sma50" | "ema200" | "bb" | "st" | "vwap" | "dc" | "kc" | "psar";
type LowerId = "rsi" | "macd";
type IndicatorId = OverlayId | LowerId;

const OVERLAY_LIST: Array<{ id: IndicatorId; label: string; group: "overlay" | "lower"; color?: string }> = [
  { id: "vol", label: "Volume", group: "overlay" },
  { id: "sma20", label: "SMA 20", group: "overlay", color: "#2962ff" },
  { id: "sma50", label: "SMA 50", group: "overlay", color: "#ff9800" },
  { id: "ema200", label: "EMA 200", group: "overlay", color: "#9c27b0" },
  { id: "bb", label: "Bollinger Bands (20, 2)", group: "overlay", color: "#0891b2" },
  { id: "st", label: "Supertrend (10, 3)", group: "overlay", color: "#00b33c" },
  { id: "vwap", label: "VWAP", group: "overlay", color: "#e91e63" },
  { id: "dc", label: "Donchian Channels (20)", group: "overlay", color: "#64748b" },
  { id: "kc", label: "Keltner Channels (20, 2)", group: "overlay", color: "#795548" },
  { id: "psar", label: "Parabolic SAR", group: "overlay", color: "#f59e0b" },
  { id: "rsi", label: "RSI (14)", group: "lower", color: "#7e57c2" },
  { id: "macd", label: "MACD (12, 26, 9)", group: "lower", color: "#2962ff" },
];

type DrawTool = "cursor" | "trend" | "hline" | "rect" | "fib";
type Anchor = { time: number; price: number };
type Drawing = { id: string; type: Exclude<DrawTool, "cursor">; p1: Anchor; p2?: Anchor; color: string };

const DRAW_COLORS = ["#2962ff", "#e91e63", "#00b33c", "#ff9800", "#7e57c2"];

function canonical(input: string): string {
  const s = input.trim().toUpperCase();
  if (s === "NEPSE" || s === "NEPSE:INDEX" || s === "NEPSE INDEX") return DEFAULT_SYMBOL;
  return s;
}
function ticker(sym: string): string {
  return sym === DEFAULT_SYMBOL ? "NEPSE" : sym;
}
function fmt(n: number | null | undefined, digits = 2): string {
  if (n == null || !Number.isFinite(n)) return "-";
  return n.toLocaleString("en-IN", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}
function readUrl(): { symbol: string; resolution: string } {
  if (typeof window === "undefined") return { symbol: DEFAULT_SYMBOL, resolution: "1D" };
  const p = new URLSearchParams(window.location.search);
  const raw = p.get("symbol");
  const res = p.get("resolution");
  return {
    symbol: raw ? canonical(raw) : DEFAULT_SYMBOL,
    resolution: TIMEFRAMES.some((r) => r.id === res) ? (res as string) : "1D",
  };
}

function Icon({ d, size = 16 }: { d: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

const ICONS = {
  cursor: "M5 3l14 8-6 2-2 6z",
  trend: "M4 19L20 5M14 5h6v6",
  hline: "M3 12h18M7 9v6M17 9v6",
  rect: "M4 6h16v12H4z",
  fib: "M4 5h16M4 9h16M4 13h16M4 17h16",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13",
  reset: "M4 4v6h6M20 20v-6h-6M5 15a7 7 0 0012 3M19 9A7 7 0 007 6",
  camera: "M4 8h3l2-2h6l2 2h3v11H4zM12 11a3 3 0 100 6 3 3 0 000-6z",
  chevron: "M6 9l6 6 6-6",
  search: "M11 4a7 7 0 104.9 12L20 20M11 8v6M8 11h6",
};

export default function TradingChart() {
  const init = useMemo(() => readUrl(), []);

  const wrapRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const lineRef = useRef<ISeriesApi<"Line"> | null>(null);
  const volRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const overlayRefs = useRef<Map<string, ISeriesApi<"Line">[]>>(new Map());
  const lowerWrapRef = useRef<HTMLDivElement>(null);
  const lowerChartRef = useRef<IChartApi | null>(null);
  const lowerSeriesRef = useRef<Record<string, ISeriesApi<"Line"> | ISeriesApi<"Histogram">>>({});
  const barsRef = useRef<Bar[]>([]);

  const [symbol, setSymbol] = useState(init.symbol);
  const [resolution, setResolution] = useState(init.resolution);
  const [lineMode, setLineMode] = useState(false);
  const [loading, setLoading] = useState(true);
  const [empty, setEmpty] = useState(false);
  const [tick, setTick] = useState(0);
  const [legend, setLegend] = useState<(Bar & { prev: number | null }) | null>(null);
  const [meta, setMeta] = useState<Sym | null>(null);
  const [noVolume, setNoVolume] = useState(false);

  // Indicators
  const [indicators, setIndicators] = useState<Set<IndicatorId>>(new Set(["vol", "sma20"]));
  const [indMenu, setIndMenu] = useState(false);
  const indMenuRef = useRef<HTMLDivElement>(null);

  // Symbol picker
  const [pickerOpen, setPickerOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Sym[]>([]);
  const pickerRef = useRef<HTMLDivElement>(null);

  // Drawing tools
  const [tool, setTool] = useState<DrawTool>("cursor");
  const [drawings, setDrawings] = useState<Drawing[]>([]);
  const [pending, setPending] = useState<Anchor | null>(null);
  const [drawColor, setDrawColor] = useState(DRAW_COLORS[0]);
  const [drawTick, setDrawTick] = useState(0);
  const toolRef = useRef<DrawTool>("cursor");
  const pendingRef = useRef<Anchor | null>(null);
  const drawColorRef = useRef(DRAW_COLORS[0]);
  useEffect(() => { toolRef.current = tool; }, [tool]);
  useEffect(() => { pendingRef.current = pending; }, [pending]);
  useEffect(() => { drawColorRef.current = drawColor; }, [drawColor]);

  // Right panel
  const [panelTab, setPanelTab] = useState<"watchlist" | "details">("watchlist");
  const [watch, setWatch] = useState<Array<{ symbol: string; last: number; chgPct: number | null }>>([]);

  const isIntraday = TIMEFRAMES.find((r) => r.id === resolution)?.intraday ?? false;
  const showLower = indicators.has("rsi") || indicators.has("macd");

  const lastBar = legend;
  const change = lastBar && lastBar.prev != null ? lastBar.c - lastBar.prev : null;
  const changePct = change != null && lastBar?.prev ? (change / lastBar.prev) * 100 : null;
  const up = (change ?? 0) >= 0;

  /* ---------------- chart init ---------------- */
  useEffect(() => {
    if (!wrapRef.current) return;
    const chart = createChart(wrapRef.current, {
      autoSize: true,
      layout: {
        background: { color: "#ffffff" },
        textColor: "#374151",
        fontSize: 11,
        attributionLogo: false,
      },
      grid: { vertLines: { color: "#f0f3f6" }, horzLines: { color: "#f0f3f6" } },
      rightPriceScale: { borderColor: "#e5e7eb", minimumWidth: 68 },
      timeScale: { borderColor: "#e5e7eb", timeVisible: false, secondsVisible: false, rightOffset: 6 },
      crosshair: {
        vertLine: { color: "#9ca3af", width: 1, style: 3, labelBackgroundColor: "#4b5563" },
        horzLine: { color: "#9ca3af", width: 1, style: 3, labelBackgroundColor: "#4b5563" },
      },
    });
    chartRef.current = chart;

    const candle = chart.addSeries(CandlestickSeries, {
      upColor: UP, downColor: DOWN, borderUpColor: UP, borderDownColor: DOWN, wickUpColor: UP, wickDownColor: DOWN,
    });
    const line = chart.addSeries(LineSeries, { color: "#2962ff", lineWidth: 2, visible: false });
    const vol = chart.addSeries(HistogramSeries, {
      priceFormat: { type: "volume" }, priceScaleId: "volume", lastValueVisible: false, priceLineVisible: false,
    });
    vol.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    candleRef.current = candle;
    lineRef.current = line;
    volRef.current = vol;

    const handleMove = (param: MouseEventParams) => {
      if (!param.time || param.point === undefined) {
        const bars = barsRef.current;
        const last = bars[bars.length - 1];
        setLegend(last ? { ...last, prev: bars.length > 1 ? bars[bars.length - 2].c : null } : null);
        return;
      }
      const t = param.time as number;
      const bars = barsRef.current;
      const b = bars.find((x) => x.t === t);
      if (!b) return;
      const i = bars.indexOf(b);
      setLegend({ ...b, prev: i > 0 ? bars[i - 1].c : null });
    };
    chart.subscribeCrosshairMove(handleMove);

    // Drawing clicks: time from x, price from candle series y.
    const clickHandler = (param: MouseEventParams) => {
      const active = toolRef.current;
      if (active === "cursor" || !param.point || !param.time) return;
      const price = candle.coordinateToPrice(param.point.y);
      if (price == null) return;
      const anchor: Anchor = { time: param.time as number, price };
      if (active === "hline") {
        setDrawings((d) => [...d, { id: `${Date.now()}`, type: "hline", p1: anchor, color: drawColorRef.current }]);
        return;
      }
      const first = pendingRef.current;
      if (!first) {
        setPending(anchor);
        pendingRef.current = anchor;
        return;
      }
      setDrawings((d) => [...d, { id: `${Date.now()}`, type: active, p1: first, p2: anchor, color: drawColorRef.current }]);
      setPending(null);
      pendingRef.current = null;
    };
    chart.subscribeClick(clickHandler);

    const redraw = () => setDrawTick((n) => n + 1);
    chart.timeScale().subscribeVisibleTimeRangeChange(redraw);
    chart.timeScale().subscribeSizeChange(redraw);
    const ro = new ResizeObserver(redraw);
    ro.observe(wrapRef.current);

    return () => {
      ro.disconnect();
      chart.unsubscribeCrosshairMove(handleMove);
      chart.unsubscribeClick(clickHandler);
      chart.remove();
      chartRef.current = null;
      candleRef.current = null;
      lineRef.current = null;
      volRef.current = null;
      overlayRefs.current.clear();
    };
  }, []);

  /* ---------------- data load ---------------- */
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === "visible") setTick((n) => n + 1);
    }, 60_000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    p.set("symbol", symbol === DEFAULT_SYMBOL ? "NEPSE" : symbol);
    p.set("resolution", resolution);
    window.history.replaceState(null, "", `${window.location.pathname}?${p.toString()}`);
  }, [symbol, resolution]);

  useEffect(() => {
    let alive = true;
    fetch(`/api/chart/udf/symbols?symbol=${encodeURIComponent(symbol === DEFAULT_SYMBOL ? "NEPSE" : symbol)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (alive && j && !j.s) setMeta(j); else if (alive) setMeta(null); })
      .catch(() => undefined);
    return () => { alive = false; };
  }, [symbol]);

  useEffect(() => {
    let alive = true;
    const ctrl = new AbortController();
    setLoading(true);
    setEmpty(false);
    (async () => {
      try {
        const now = Math.floor(Date.now() / 1000);
        const from = isIntraday ? now - 60 * 86400 : 0;
        const url = `/api/chart/udf/history?symbol=${encodeURIComponent(symbol)}&resolution=${resolution}&from=${from}&to=${now + 86400}`;
        const r = await fetch(url, { cache: "no-store", signal: ctrl.signal });
        const j = (await r.json()) as UdfResp;
        if (!alive) return;
        const candle = candleRef.current;
        const line = lineRef.current;
        const vol = volRef.current;
        const chart = chartRef.current;
        if (!candle || !line || !vol || !chart) { setLoading(false); return; }
        if (!r.ok || j.s !== "ok" || !j.t?.length) {
          barsRef.current = [];
          candle.setData([]); line.setData([]); vol.setData([]);
          setLegend(null); setEmpty(true); setLoading(false); return;
        }
        const bars: Bar[] = j.t.map((t, i) => ({
          t, o: j.o![i], h: j.h![i], l: j.l![i], c: j.c![i],
          v: j.no_volume ? null : (j.v?.[i] ?? null),
        }));
        barsRef.current = bars;
        const ts = (t: number) => t as UTCTimestamp;
        candle.setData(bars.map((b) => ({ time: ts(b.t), open: b.o, high: b.h, low: b.l, close: b.c })));
        line.setData(bars.map((b) => ({ time: ts(b.t), value: b.c })));
        setNoVolume(Boolean(j.no_volume));
        if (!j.no_volume) {
          vol.setData(bars.filter((b) => b.v != null && b.v > 0).map((b) => ({
            time: ts(b.t), value: b.v as number,
            color: b.c >= b.o ? "rgba(0,204,68,0.45)" : "rgba(230,0,0,0.45)",
          })));
        } else vol.setData([]);
        chart.timeScale().applyOptions({ timeVisible: isIntraday, secondsVisible: false });
        chart.timeScale().fitContent();
        const last = bars[bars.length - 1];
        setLegend({ ...last, prev: bars.length > 1 ? bars[bars.length - 2].c : null });
        setLoading(false);
      } catch {
        if (alive) { setLoading(false); setEmpty(true); }
      }
    })();
    return () => { alive = false; ctrl.abort(); };
  }, [symbol, resolution, isIntraday, tick]);

  useEffect(() => {
    candleRef.current?.applyOptions({ visible: !lineMode });
    lineRef.current?.applyOptions({ visible: lineMode });
  }, [lineMode]);

  useEffect(() => {
    volRef.current?.applyOptions({ visible: indicators.has("vol") });
  }, [indicators]);

  /* ---------------- overlays ---------------- */
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const bars = barsRef.current;
    const ibars: IndBar[] = bars.filter((b) => b.v != null).map((b) => ({ ...b, v: b.v as number }));
    const allIb: IndBar[] = bars.map((b) => ({ ...b, v: b.v ?? 0 }));

    // Remove old overlay series.
    for (const list of overlayRefs.current.values()) for (const s of list) chart.removeSeries(s);
    overlayRefs.current.clear();

    const ts = (t: number) => t as UTCTimestamp;
    const toLine = (pts: Pt[]): LineData[] => pts.map((p) => ({ time: ts(p.time), value: p.value }));
    const addLine = (id: string, pts: Pt[], color: string, width: 1 | 2 = 1, style?: number) => {
      if (!pts.length) return;
      const s = chart.addSeries(LineSeries, {
        color, lineWidth: width, priceLineVisible: false, lastValueVisible: false,
        ...(style ? { lineStyle: style } : {}),
      });
      s.setData(toLine(pts));
      const arr = overlayRefs.current.get(id) ?? [];
      arr.push(s); overlayRefs.current.set(id, arr);
    };

    if (bars.length) {
      if (indicators.has("sma20")) addLine("sma20", sma(allIb, 20), "#2962ff", 2);
      if (indicators.has("sma50")) addLine("sma50", sma(allIb, 50), "#ff9800", 2);
      if (indicators.has("ema200")) addLine("ema200", ema(allIb, 200), "#9c27b0", 2);
      if (indicators.has("bb")) {
        const bb = bollinger(allIb, 20, 2);
        addLine("bb-u", bb.upper, "#0891b2", 1, 2);
        addLine("bb-m", bb.basis, "#0891b2", 1);
        addLine("bb-l", bb.lower, "#0891b2", 1, 2);
      }
      if (indicators.has("st")) {
        const st = supertrend(allIb, 10, 3);
        addLine("st-up", st.up, "#00b33c", 2);
        addLine("st-down", st.down, "#e60000", 2);
      }
      if (indicators.has("vwap")) addLine("vwap", vwap(ibars), "#e91e63", 2);
      if (indicators.has("dc")) {
        const dc = donchian(allIb, 20);
        addLine("dc-u", dc.upper, "#64748b", 1, 2);
        addLine("dc-l", dc.lower, "#64748b", 1, 2);
      }
      if (indicators.has("kc")) {
        const kc = keltner(allIb, 20, 2);
        addLine("kc-u", kc.upper, "#795548", 1, 2);
        addLine("kc-m", kc.mid, "#795548", 1);
        addLine("kc-l", kc.lower, "#795548", 1, 2);
      }
      if (indicators.has("psar")) addLine("psar", psar(allIb), "#f59e0b", 1);
    }
    setDrawTick((n) => n + 1);
  }, [indicators, symbol, resolution, tick, loading]);

  /* ---------------- lower pane (RSI / MACD) ---------------- */
  useEffect(() => {
    if (!showLower || !lowerWrapRef.current) {
      lowerChartRef.current?.remove();
      lowerChartRef.current = null;
      lowerSeriesRef.current = {};
      return;
    }
    const el = lowerWrapRef.current;
    let chart = lowerChartRef.current;
    if (!chart) {
      chart = createChart(el, {
        autoSize: true,
        layout: { background: { color: "#ffffff" }, textColor: "#374151", fontSize: 10, attributionLogo: false },
        grid: { vertLines: { color: "#f0f3f6" }, horzLines: { color: "#f0f3f6" } },
        rightPriceScale: { borderColor: "#e5e7eb", minimumWidth: 68 },
        timeScale: { borderColor: "#e5e7eb", timeVisible: true, secondsVisible: false, rightOffset: 6 },
        crosshair: { vertLine: { visible: false }, horzLine: { labelBackgroundColor: "#4b5563" } },
      });
      lowerChartRef.current = chart;
    }
    const lc = chart;
    const main = chartRef.current;
    const sync = (range: LogicalRange | null) => {
      if (range && lowerChartRef.current) lowerChartRef.current.timeScale().setVisibleLogicalRange(range);
    };
    main?.timeScale().subscribeVisibleLogicalRangeChange(sync);

    for (const s of Object.values(lowerSeriesRef.current)) { try { lc.removeSeries(s); } catch { /* gone */ } }
    lowerSeriesRef.current = {};
    const bars = barsRef.current.map((b) => ({ ...b, v: b.v ?? 0 }));
    const ts = (t: number) => t as UTCTimestamp;
    const toLine = (pts: Pt[]): LineData[] => pts.map((p) => ({ time: ts(p.time), value: p.value }));

    if (indicators.has("rsi")) {
      const s = lc.addSeries(LineSeries, { color: "#7e57c2", lineWidth: 1, priceLineVisible: false, lastValueVisible: true });
      s.setData(toLine(rsi(bars, 14)));
      lowerSeriesRef.current.rsi = s;
    }
    if (indicators.has("macd")) {
      const m = macd(bars, 12, 26, 9);
      const hist = lc.addSeries(HistogramSeries, { priceLineVisible: false, lastValueVisible: false });
      hist.setData(m.hist.map((p) => ({ time: ts(p.time), value: p.value, color: p.value >= 0 ? "rgba(0,204,68,0.5)" : "rgba(230,0,0,0.5)" })));
      const line = lc.addSeries(LineSeries, { color: "#2962ff", lineWidth: 1, priceLineVisible: false, lastValueVisible: false });
      line.setData(toLine(m.macd));
      const sig = lc.addSeries(LineSeries, { color: "#ff9800", lineWidth: 1, priceLineVisible: false, lastValueVisible: false });
      sig.setData(toLine(m.signal));
      lowerSeriesRef.current.hist = hist;
      lowerSeriesRef.current.macd = line;
      lowerSeriesRef.current.sig = sig;
    }
    lc.timeScale().applyOptions({ timeVisible: isIntraday || resolution === "1D" });
    lc.timeScale().fitContent();
    const range = main?.timeScale().getVisibleLogicalRange();
    if (range) lc.timeScale().setVisibleLogicalRange(range);

    return () => {
      main?.timeScale().unsubscribeVisibleLogicalRangeChange(sync);
    };
  }, [showLower, indicators, symbol, resolution, tick, loading, isIntraday]);

  useEffect(() => () => {
    lowerChartRef.current?.remove();
    lowerChartRef.current = null;
  }, []);

  /* ---------------- symbol search ---------------- */
  useEffect(() => {
    if (!pickerOpen) return;
    let alive = true;
    const t = setTimeout(() => {
      fetch(`/api/chart/udf/search?query=${encodeURIComponent(query)}&limit=40`)
        .then((r) => (r.ok ? r.json() : []))
        .then((rows: Sym[]) => { if (alive && Array.isArray(rows)) setResults(rows); })
        .catch(() => undefined);
    }, query ? 180 : 0);
    return () => { alive = false; clearTimeout(t); };
  }, [query, pickerOpen]);

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) setPickerOpen(false);
      if (indMenuRef.current && !indMenuRef.current.contains(e.target as Node)) setIndMenu(false);
    };
    window.addEventListener("pointerdown", onDown);
    return () => window.removeEventListener("pointerdown", onDown);
  }, []);

  /* ---------------- watchlist ---------------- */
  useEffect(() => {
    let alive = true;
    const now = Math.floor(Date.now() / 1000);
    Promise.all(
      WATCH_SYMBOLS.map(async (s) => {
        try {
          const r = await fetch(`/api/chart/udf/history?symbol=${s}&resolution=1D&from=0&to=${now + 86400}&countback=2`);
          const j = (await r.json()) as UdfResp;
          if (j.s !== "ok" || !j.c?.length) return { symbol: s, last: 0, chgPct: null };
          const last = j.c[j.c.length - 1];
          const prev = j.c.length > 1 ? j.c[j.c.length - 2] : null;
          return { symbol: s, last, chgPct: prev ? ((last - prev) / prev) * 100 : null };
        } catch {
          return { symbol: s, last: 0, chgPct: null };
        }
      }),
    ).then((rows) => { if (alive) setWatch(rows); });
    return () => { alive = false; };
  }, [tick]);

  /* ---------------- drawing helpers ---------------- */
  const pickSymbol = useCallback((sym: string) => {
    setSymbol(canonical(sym));
    setPickerOpen(false);
    setQuery("");
    setDrawings([]);
    setPending(null);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setPending(null);
        setTool("cursor");
        setPickerOpen(false);
        setIndMenu(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const proj = useCallback((a: Anchor): { x: number; y: number } | null => {
    const chart = chartRef.current;
    const series = candleRef.current;
    if (!chart || !series) return null;
    const x = chart.timeScale().timeToCoordinate(a.time as Time);
    const y = series.priceToCoordinate(a.price);
    if (x == null || y == null) return null;
    return { x, y };
  }, []);

  const toggleIndicator = (id: IndicatorId) => {
    setIndicators((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const pendingToolLabel = useMemo(() => {
    if (tool === "cursor") return "Cursor";
    const names: Record<Exclude<DrawTool, "cursor">, string> = {
      trend: "Trend Line", hline: "Horizontal Line", rect: "Rectangle", fib: "Fib Retracement",
    };
    return `${names[tool]} — click chart${tool === "hline" ? "" : pending ? " (second point)" : " (first point)"}`;
  }, [tool, pending]);

  const isIndex = meta?.type === "index" || symbol === DEFAULT_SYMBOL;

  return (
    <section className="mb-4 overflow-hidden rounded-xl border border-border bg-surface" aria-label="NEPSE Trading Chart">
      {/* Top toolbar */}
      <div className="flex flex-wrap items-center gap-1 border-b border-border bg-[#f8f9fb] px-2 py-1.5">
        {/* Symbol picker */}
        <div className="relative" ref={pickerRef}>
          <button
            type="button"
            onClick={() => { setPickerOpen((o) => !o); setQuery(""); }}
            className="flex min-w-[130px] items-center justify-between gap-2 rounded-md border border-border bg-white px-2.5 py-1.5 text-xs font-bold text-foreground hover:border-[#2962ff]"
          >
            <span className="flex items-center gap-1.5">
              <Icon d={ICONS.search} size={14} />
              {ticker(symbol)}
            </span>
            <Icon d={ICONS.chevron} size={12} />
          </button>
          {pickerOpen && (
            <div className="absolute left-0 top-full z-30 mt-1 w-[300px] overflow-hidden rounded-lg border border-border bg-white shadow-xl">
              <div className="border-b border-border p-2">
                <input
                  autoFocus
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter" && results[0]) pickSymbol(results[0].symbol); }}
                  placeholder="Search symbol (e.g. NABIL, NEPSE)"
                  className="w-full rounded border border-border px-2 py-1.5 text-xs outline-none focus:border-[#2962ff]"
                />
              </div>
              <ul className="max-h-72 overflow-y-auto py-1">
                {results.map((r) => (
                  <li key={r.symbol}>
                    <button
                      type="button"
                      onClick={() => pickSymbol(r.symbol)}
                      className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-xs hover:bg-[#eef4ff]"
                    >
                      <span className="font-bold text-foreground">{r.symbol}</span>
                      <span className="truncate text-[10px] text-muted">{r.description}</span>
                    </button>
                  </li>
                ))}
                {results.length === 0 && <li className="px-3 py-2 text-xs text-muted">No symbol found</li>}
              </ul>
            </div>
          )}
        </div>

        <span className="mx-1 h-5 w-px bg-border" />

        {/* Timeframes */}
        <div className="flex items-center gap-0.5 rounded-md bg-white p-0.5 ring-1 ring-border">
          {TIMEFRAMES.map((tf) => (
            <button
              key={tf.id}
              type="button"
              onClick={() => setResolution(tf.id)}
              className={`rounded px-2 py-1 text-[11px] font-bold ${resolution === tf.id ? "bg-[#2962ff] text-white" : "text-muted hover:bg-[#eef4ff] hover:text-foreground"}`}
            >
              {tf.label}
            </button>
          ))}
        </div>

        <span className="mx-1 h-5 w-px bg-border" />

        {/* Chart type */}
        <div className="flex items-center gap-0.5 rounded-md bg-white p-0.5 ring-1 ring-border">
          <button type="button" onClick={() => setLineMode(false)} className={`rounded px-2 py-1 text-[11px] font-bold ${!lineMode ? "bg-foreground text-white" : "text-muted hover:text-foreground"}`}>Candles</button>
          <button type="button" onClick={() => setLineMode(true)} className={`rounded px-2 py-1 text-[11px] font-bold ${lineMode ? "bg-foreground text-white" : "text-muted hover:text-foreground"}`}>Line</button>
        </div>

        {/* Indicators menu */}
        <div className="relative" ref={indMenuRef}>
          <button
            type="button"
            onClick={() => setIndMenu((o) => !o)}
            className="flex items-center gap-1 rounded-md border border-border bg-white px-2.5 py-1.5 text-[11px] font-bold text-foreground hover:border-[#2962ff]"
          >
            Indicators
            <span className="rounded bg-[#2962ff] px-1 text-[9px] text-white">{indicators.size}</span>
            <Icon d={ICONS.chevron} size={11} />
          </button>
          {indMenu && (
            <div className="absolute left-0 top-full z-30 mt-1 w-[240px] rounded-lg border border-border bg-white p-1.5 shadow-xl">
              <p className="px-2 py-1 text-[10px] font-bold uppercase tracking-wide text-muted">Overlays</p>
              {OVERLAY_LIST.filter((i) => i.group === "overlay").map((i) => (
                <label key={i.id} className="flex cursor-pointer items-center justify-between rounded px-2 py-1.5 text-xs hover:bg-[#eef4ff]">
                  <span className="flex items-center gap-2">
                    <span className="h-2 w-2 rounded-full" style={{ background: i.color ?? "#64748b" }} />
                    {i.label}
                  </span>
                  <input type="checkbox" checked={indicators.has(i.id)} onChange={() => toggleIndicator(i.id)} className="accent-[#2962ff]" />
                </label>
              ))}
              <p className="mt-1 border-t border-border px-2 pb-1 pt-2 text-[10px] font-bold uppercase tracking-wide text-muted">Lower pane</p>
              {OVERLAY_LIST.filter((i) => i.group === "lower").map((i) => (
                <label key={i.id} className="flex cursor-pointer items-center justify-between rounded px-2 py-1.5 text-xs hover:bg-[#eef4ff]">
                  <span className="flex items-center gap-2">
                    <span className="h-2 w-2 rounded-full" style={{ background: i.color ?? "#64748b" }} />
                    {i.label}
                  </span>
                  <input type="checkbox" checked={indicators.has(i.id)} onChange={() => toggleIndicator(i.id)} className="accent-[#2962ff]" />
                </label>
              ))}
            </div>
          )}
        </div>

        <div className="ml-auto flex items-center gap-1">
          {pendingToolLabel !== "Cursor" && (
            <span className="hidden rounded bg-[#fff7e6] px-2 py-1 text-[10px] text-[#92600a] sm:inline">{pendingToolLabel}</span>
          )}
          <button type="button" title="Reset zoom" onClick={() => chartRef.current?.timeScale().fitContent()} className="rounded p-1.5 text-muted hover:bg-[#eef4ff] hover:text-foreground">
            <Icon d={ICONS.reset} size={15} />
          </button>
          <button
            type="button"
            title="Fullscreen"
            onClick={() => wrapRef.current?.parentElement?.parentElement?.requestFullscreen?.().catch(() => undefined)}
            className="rounded p-1.5 text-muted hover:bg-[#eef4ff] hover:text-foreground"
          >
            <Icon d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" size={15} />
          </button>
        </div>
      </div>

      {/* Body: left tools + chart + right panel */}
      <div className="flex min-h-[560px] flex-col lg:flex-row">
        {/* Left drawing toolbar */}
        <div className="flex shrink-0 items-center gap-0.5 border-b border-border bg-[#f8f9fb] px-1.5 py-1 lg:flex-col lg:border-b-0 lg:border-r lg:py-2">
          {([
            ["cursor", ICONS.cursor, "Cursor / Pan"],
            ["trend", ICONS.trend, "Trend Line"],
            ["hline", ICONS.hline, "Horizontal Line"],
            ["rect", ICONS.rect, "Rectangle"],
            ["fib", ICONS.fib, "Fib Retracement"],
          ] as Array<[DrawTool, string, string]>).map(([t, icon, title]) => (
            <button
              key={t}
              type="button"
              title={title}
              onClick={() => { setTool(t); setPending(null); }}
              className={`rounded p-2 ${tool === t ? "bg-[#2962ff] text-white" : "text-muted hover:bg-[#eef4ff] hover:text-foreground"}`}
            >
              <Icon d={icon} size={16} />
            </button>
          ))}
          <span className="mx-1 h-5 w-px bg-border lg:mx-0 lg:my-1 lg:h-px lg:w-5" />
          <div className="flex items-center gap-1 px-1" title="Drawing color">
            {DRAW_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={`Color ${c}`}
                onClick={() => setDrawColor(c)}
                className={`h-3.5 w-3.5 rounded-full ring-offset-1 ${drawColor === c ? "ring-2 ring-foreground" : ""}`}
                style={{ background: c }}
              />
            ))}
          </div>
          <span className="mx-1 h-5 w-px bg-border lg:mx-0 lg:my-1 lg:h-px lg:w-5" />
          <button type="button" title="Delete all drawings" onClick={() => { setDrawings([]); setPending(null); }} className="rounded p-2 text-muted hover:bg-[#eef4ff] hover:text-[#e60000]">
            <Icon d={ICONS.trash} size={16} />
          </button>
        </div>

        {/* Chart + lower pane */}
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="relative h-[400px] w-full sm:h-[440px]">
            <div ref={wrapRef} className="h-full w-full" />

            {/* Drawing overlay */}
            <svg className="pointer-events-none absolute inset-0 z-10 h-full w-full overflow-hidden">
              {(() => {
                void drawTick;
                const items: React.ReactNode[] = [];
                const all: Drawing[] = [...drawings];
                if (pending && tool !== "cursor" && tool !== "hline") {
                  all.push({ id: "pending", type: tool, p1: pending, color: drawColor });
                }
                for (const d of all) {
                  const a = proj(d.p1);
                  if (!a) continue;
                  if (d.type === "hline") {
                    items.push(<line key={d.id} x1={0} x2="100%" y1={a.y} y2={a.y} stroke={d.color} strokeWidth={1.5} strokeDasharray={d.id === "pending" ? "4 4" : undefined} />);
                    continue;
                  }
                  if (!d.p2) {
                    items.push(<circle key={`${d.id}-p`} cx={a.x} cy={a.y} r={3.5} fill={d.color} />);
                    continue;
                  }
                  const b = proj(d.p2);
                  if (!b) continue;
                  if (d.type === "trend") {
                    items.push(<line key={d.id} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={d.color} strokeWidth={1.5} />);
                  } else if (d.type === "rect") {
                    items.push(<rect key={d.id} x={Math.min(a.x, b.x)} y={Math.min(a.y, b.y)} width={Math.abs(b.x - a.x)} height={Math.abs(b.y - a.y)} fill={`${d.color}18`} stroke={d.color} strokeWidth={1.5} />);
                  } else if (d.type === "fib") {
                    const levels = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
                    const x1 = Math.min(a.x, b.x), x2 = Math.max(a.x, b.x);
                    for (const lv of levels) {
                      const y = a.y + (b.y - a.y) * lv;
                      const price = d.p1.price + (d.p2.price - d.p1.price) * lv;
                      items.push(<g key={`${d.id}-${lv}`}>
                        <line x1={x1} x2={x2} y1={y} y2={y} stroke={d.color} strokeWidth={1} strokeDasharray={lv === 0 || lv === 1 ? undefined : "3 3"} />
                        <text x={x1 + 3} y={y - 2} fontSize={9} fill={d.color}>{lv} ({fmt(price)})</text>
                      </g>);
                    }
                  }
                }
                return items;
              })()}
            </svg>

            {/* Legend */}
            <div className="pointer-events-none absolute left-2 top-2 z-20 flex max-w-[calc(100%-84px)] flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] sm:text-[11px]">
              <span className="font-black text-foreground">{ticker(symbol)}</span>
              {meta?.description ? <span className="truncate text-muted">{meta.description}</span> : null}
              <span className="text-muted">· {TIMEFRAMES.find((r) => r.id === resolution)?.label}</span>
              {legend && (
                <>
                  <span className="text-muted">O <b className="text-foreground">{fmt(legend.o)}</b></span>
                  <span className="text-muted">H <b className="text-foreground">{fmt(legend.h)}</b></span>
                  <span className="text-muted">L <b className="text-foreground">{fmt(legend.l)}</b></span>
                  <span className="text-muted">C <b className="text-foreground">{fmt(legend.c)}</b></span>
                  {change != null && changePct != null && (
                    <span className={up ? "font-bold text-[#00b33c]" : "font-bold text-[#e60000]"}>
                      {up ? "+" : ""}{fmt(change)} ({up ? "+" : ""}{fmt(changePct)}%)
                    </span>
                  )}
                  {legend.v != null && (
                    <span className="text-muted">Vol <b className="text-foreground">{legend.v.toLocaleString("en-IN")}</b></span>
                  )}
                </>
              )}
            </div>

            {loading && <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center text-xs text-muted">चार्ट लोड हुँदैछ…</div>}
            {!loading && empty && <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center text-xs text-muted">No data</div>}

            <a href="https://www.tradingview.com/lightweight-charts/" target="_blank" rel="noreferrer" className="absolute bottom-1 right-20 z-20 text-[9px] text-muted/70 hover:underline">
              TradingView Lightweight Charts™
            </a>
          </div>

          {/* Lower indicator pane */}
          {showLower && (
            <div className="relative h-[150px] w-full border-t border-border">
              <div className="pointer-events-none absolute left-2 top-1 z-20 text-[10px] font-bold text-muted">
                {indicators.has("rsi") && "RSI (14)"}
                {indicators.has("rsi") && indicators.has("macd") && " · "}
                {indicators.has("macd") && "MACD (12, 26, 9)"}
              </div>
              <div ref={lowerWrapRef} className="h-full w-full" />
            </div>
          )}
        </div>

        {/* Right sidebar */}
        <aside className="w-full shrink-0 border-t border-border bg-white lg:w-[230px] lg:border-l lg:border-t-0">
          <div className="flex border-b border-border text-[11px] font-bold">
            <button type="button" onClick={() => setPanelTab("watchlist")} className={`flex-1 px-2 py-2 ${panelTab === "watchlist" ? "border-b-2 border-[#2962ff] text-foreground" : "text-muted hover:text-foreground"}`}>Watchlist</button>
            <button type="button" onClick={() => setPanelTab("details")} className={`flex-1 px-2 py-2 ${panelTab === "details" ? "border-b-2 border-[#2962ff] text-foreground" : "text-muted hover:text-foreground"}`}>Details</button>
          </div>

          {panelTab === "watchlist" && (
            <ul className="max-h-[420px] overflow-y-auto lg:max-h-none">
              {watch.map((w) => {
                const pos = (w.chgPct ?? 0) >= 0;
                const active = w.symbol === symbol;
                return (
                  <li key={w.symbol}>
                    <button
                      type="button"
                      onClick={() => pickSymbol(w.symbol)}
                      className={`flex w-full items-center justify-between px-3 py-1.5 text-[11px] hover:bg-[#eef4ff] ${active ? "bg-[#eef4ff]" : ""}`}
                    >
                      <span className="font-bold text-foreground">{w.symbol}</span>
                      <span className="flex items-center gap-2 tabular-nums">
                        <span className="text-foreground">{w.last ? fmt(w.last) : "-"}</span>
                        <span className={`w-12 text-right font-bold ${pos ? "text-[#00b33c]" : "text-[#e60000]"}`}>
                          {w.chgPct == null ? "-" : `${pos ? "+" : ""}${fmt(w.chgPct)}%`}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
              {watch.length === 0 && <li className="px-3 py-3 text-[11px] text-muted">Loading watchlist…</li>}
            </ul>
          )}

          {panelTab === "details" && (
            <div className="space-y-2 px-3 py-2.5 text-[11px]">
              <div>
                <p className="text-sm font-black text-foreground">{ticker(symbol)}</p>
                <p className="text-[10px] text-muted">{meta?.description ?? ""}</p>
              </div>
              {legend ? (
                <dl className="grid grid-cols-2 gap-x-2 gap-y-1.5">
                  {([
                    ["Open", fmt(legend.o)],
                    ["High", fmt(legend.h)],
                    ["Low", fmt(legend.l)],
                    ["Close", fmt(legend.c)],
                    ["Change", change == null ? "-" : `${up ? "+" : ""}${fmt(change)} (${up ? "+" : ""}${fmt(changePct)}%)`],
                    ["Volume", legend.v == null || noVolume ? "-" : legend.v.toLocaleString("en-IN")],
                    ["Timeframe", TIMEFRAMES.find((r) => r.id === resolution)?.label ?? resolution],
                    ["Type", isIndex ? "Index" : "Stock"],
                  ] as Array<[string, string]>).map(([k, v]) => (
                    <div key={k}>
                      <dt className="text-[9px] uppercase tracking-wide text-muted">{k}</dt>
                      <dd className={`font-bold ${k === "Change" ? (up ? "text-[#00b33c]" : "text-[#e60000]") : "text-foreground"}`}>{v}</dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <p className="text-muted">No data</p>
              )}
              <div className="border-t border-border pt-2">
                <p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-muted">Active indicators</p>
                <div className="flex flex-wrap gap-1">
                  {OVERLAY_LIST.filter((i) => indicators.has(i.id)).map((i) => (
                    <span key={i.id} className="rounded bg-[#eef4ff] px-1.5 py-0.5 text-[10px] text-[#2962ff]">{i.label}</span>
                  ))}
                  {indicators.size === 0 && <span className="text-muted">None</span>}
                </div>
              </div>
            </div>
          )}
        </aside>
      </div>
    </section>
  );
}
