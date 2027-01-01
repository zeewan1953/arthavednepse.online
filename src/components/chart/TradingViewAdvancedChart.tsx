"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Logo } from "@/components/Logo";
import { NepseDatafeed, normalizeSymbol } from "@/lib/tradingview/datafeed";
import { useMarketStream } from "@/lib/useMarketStream";
import { getMarketSession, getNPTNow } from "@/lib/market-hours";

type TvSubscription = {
  subscribe(scope: unknown, cb: () => void): void;
  unsubscribe(scope: unknown, cb: () => void): void;
};

type TvChart = {
  symbol(): string;
  resolution(): string;
  resetData?(): void;
  getAllShapes(): Array<{ id: string; name: string }>;
  getAllStudies(): Array<{ id: string; name: string }>;
  getShapeById(id: string): {
    getProperties(): Record<string, unknown>;
    getPoints(): Array<{ time: number; price?: number }>;
    setPoints(points: Array<{ time: number; price: number }>): void;
    setProperties(props: Record<string, unknown>): void;
  };
  removeEntity(id: string): void;
  createShape(point: { time: number; price: number }, options: Record<string, unknown>): Promise<string>;
  createStudy(name: string, forceOverlay?: boolean, lock?: boolean, inputs?: Record<string, unknown>): Promise<string>;
  onSymbolChanged(): TvSubscription;
  onIntervalChanged(): TvSubscription;
  setVisibleRange(range: { from: number; to: number }): void;
  setBarSpacing?(spacing: number): void;
  watermark?(): {
    tickerVisibility(): { setValue(value: boolean): void };
    intervalVisibility(): { setValue(value: boolean): void };
    descriptionVisibility(): { setValue(value: boolean): void };
  };
};

type TvWidget = {
  onChartReady(cb: () => void): void;
  chartReady?(): Promise<void>;
  activeChart(): TvChart;
  remove(): void;
};

type TvNamespace = {
  widget: new (options: Record<string, unknown>) => TvWidget;
};

declare global {
  interface Window {
    TradingView?: TvNamespace;
    tvWidget?: TvWidget;
  }
}

let libraryPromise: Promise<void> | null = null;

function loadLibrary(): Promise<void> {
  if (typeof window === "undefined") return Promise.reject(new Error("Browser only"));
  if (window.TradingView?.widget) return Promise.resolve();
  if (libraryPromise) return libraryPromise;
  libraryPromise = new Promise<void>((resolve, reject) => {
    // The charting library is code-split: the main script defines the global
    // namespace synchronously, but `TradingView.widget` is attached only after
    // its first lazy bundle finishes loading. Poll for it instead of treating
    // the script's `load` event as "ready".
    const ready = () => Boolean(window.TradingView?.widget);
    const poll = (deadline: number) => {
      if (ready()) {
        resolve();
        return;
      }
      if (Date.now() > deadline) {
        reject(new Error("Chart library loaded, but TradingView.widget is missing."));
        return;
      }
      window.setTimeout(() => poll(deadline), 50);
    };
    const startPolling = () => poll(Date.now() + 20_000);
    const fail = () => reject(new Error("Could not load the chart library."));
    const existing = document.querySelector<HTMLScriptElement>("script[data-tv-library]");
    if (existing) {
      if (ready()) resolve();
      else {
        existing.addEventListener("load", startPolling, { once: true });
        existing.addEventListener("error", fail, { once: true });
        // The script may already have loaded before we attached listeners.
        startPolling();
      }
      return;
    }
    const script = document.createElement("script");
    script.src = "/charting_library/charting_library.js";
    script.async = true;
    script.dataset.tvLibrary = "1";
    script.addEventListener("load", startPolling, { once: true });
    script.addEventListener("error", fail, { once: true });
    document.head.appendChild(script);
    // Cover the case where the cached script never fires `load` again.
    startPolling();
  });
  libraryPromise.catch(() => {
    libraryPromise = null;
  });
  return libraryPromise;
}

/**
 * The chart engine draws inside a `blob:` iframe. Some browsers (and some
 * desktop shells) block that silently: the iframe stays empty and the engine
 * never becomes ready. Test it once, so the page can show the fallback chart
 * at once instead of waiting for a timeout.
 */
function blobIframeWorks(): Promise<boolean> {
  return new Promise((resolve) => {
    let frame: HTMLIFrameElement | null = null;
    let url = "";
    const finish = (value: boolean) => {
      try {
        frame?.remove();
        if (url) URL.revokeObjectURL(url);
      } catch {
        /* cleanup is best effort */
      }
      resolve(value);
    };
    try {
      url = URL.createObjectURL(new Blob(["<!doctype html><body>chart-engine-probe</body>"], { type: "text/html" }));
      frame = document.createElement("iframe");
      frame.style.cssText = "position:absolute;left:-9999px;top:0;width:2px;height:2px;border:0;opacity:0";
      frame.src = url;
      frame.addEventListener("load", () => {
        try {
          finish((frame?.contentDocument?.body?.textContent ?? "").includes("chart-engine-probe"));
        } catch {
          finish(false);
        }
      });
      document.body.appendChild(frame);
      window.setTimeout(() => finish(false), 1500);
    } catch {
      finish(false);
    }
  });
}

const CHART_NAME = "TradingView Advanced Chart";
const SECTION_NAME = "DHI ATR Resistance";
const AV_PREFIX = "AV S/R";
const SR_KEY = "av-sr-settings";
const SR_STATE_KEY = "av-sr-state";
const STUDY_KEY = "av-studies";

type SavedStudy = { name: string; inputs: Record<string, unknown> };

function readSavedStudies(): SavedStudy[] {
  try {
    const raw = window.localStorage.getItem(STUDY_KEY);
    if (!raw) return [];
    const value = JSON.parse(raw) as SavedStudy[];
    return Array.isArray(value) ? value.filter((s) => s && typeof s.name === "string") : [];
  } catch {
    return [];
  }
}

function saveStudyConfig(study: SavedStudy): void {
  try {
    const list = readSavedStudies().filter((s) => s.name !== study.name);
    list.push(study);
    window.localStorage.setItem(STUDY_KEY, JSON.stringify(list));
  } catch {
    /* storage can be unavailable */
  }
}


type SrLevel = { text: string; price: number; color: string };
type SrState = { symbol: string; resolution: string; levels: SrLevel[] };

const NPT_CLOCK = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Kathmandu",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

type SrSettings = { lookback: number; sensitivity: number };

function readSrSettings(): SrSettings {
  try {
    const raw = window.localStorage.getItem(SR_KEY);
    if (raw) {
      const value = JSON.parse(raw) as Partial<SrSettings>;
      const lookback = Math.round(Number(value.lookback));
      const sensitivity = Math.round(Number(value.sensitivity));
      if (lookback >= 30 && lookback <= 2000 && sensitivity >= 1 && sensitivity <= 20) {
        return { lookback, sensitivity };
      }
    }
  } catch {
    /* use defaults */
  }
  return { lookback: 240, sensitivity: 3 };
}

function mark(name: string): void {
  try {
    performance.mark(name);
  } catch {
    /* marks are optional diagnostics */
  }
}

function readSrState(): SrState | null {
  try {
    const raw = window.localStorage.getItem(SR_STATE_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<SrState>;
    if (!value.symbol || !value.resolution || !Array.isArray(value.levels) || !value.levels.length) return null;
    return {
      symbol: String(value.symbol),
      resolution: String(value.resolution),
      levels: value.levels
        .map((l) => ({ text: String(l.text ?? ""), price: Number(l.price), color: String(l.color ?? "#C62828") }))
        .filter((l) => l.text.startsWith(AV_PREFIX) && Number.isFinite(l.price) && l.price > 0),
    };
  } catch {
    return null;
  }
}

function levelKey(text: string): string {
  return text.match(/AV S\/R\s+([RS]\d)/)?.[1] ?? text;
}

function saveSrState(chart: TvChart): void {
  try {
    const levels = avShapeIds(chart).map((id) => {
      const shape = chart.getShapeById(id);
      const props = shape.getProperties();
      const point = shape.getPoints()[0];
      const price = Number(point?.price);
      let text = String(props.text ?? props.Text ?? "");
      // Keep the on-chart label equal to the dragged price.
      if (Number.isFinite(price) && price > 0) {
        const cut = text.search(/\d+(?:\.\d+)?$/);
        if (cut > 0) {
          const nextText = `${text.slice(0, cut)}${price.toFixed(2)}`;
          if (nextText !== text) {
            try {
              shape.setProperties({ ...props, text: nextText });
              text = nextText;
            } catch {
              /* label update is cosmetic */
            }
          }
        }
      }
      return {
        text,
        price,
        color: String(props.linecolor ?? props.lineColor ?? (text.includes(" S") ? "#087A50" : "#C62828")),
      };
    }).filter((l) => Number.isFinite(l.price) && l.price > 0);
    if (!levels.length) return;
    const state: SrState = { symbol: normalizeSymbol(chart.symbol()), resolution: chart.resolution(), levels };
    window.localStorage.setItem(SR_STATE_KEY, JSON.stringify(state));
  } catch {
    /* storage can be unavailable in private mode */
  }
}

function shapeText(chart: TvChart, id: string): string {
  try {
    const props = chart.getShapeById(id).getProperties();
    return String(props.text ?? props.Text ?? "");
  } catch {
    return "";
  }
}

function avShapeIds(chart: TvChart): string[] {
  try {
    return chart
      .getAllShapes()
      .filter((shape) => shapeText(chart, shape.id).startsWith(AV_PREFIX))
      .map((shape) => shape.id);
  } catch {
    return [];
  }
}


/**
 * Some symbols stop trading: mutual funds close, debentures rarely trade. The
 * chart then opens on the latest date, where the database has no bar, and the
 * screen looks empty even though history is stored. Move the view to the end of
 * the stored history and say what the newest bar is.
 *
 * Returns a short note for stale or almost empty symbols, else null.
 */
function fmtVol(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v) || v <= 0) return "—";
  if (v >= 1e9) return `${(v / 1e9).toFixed(2)}B`;
  if (v >= 1e6) return `${(v / 1e6).toFixed(2)}M`;
  if (v >= 1e3) return `${(v / 1e3).toFixed(2)}K`;
  return String(Math.round(v));
}

async function focusStoredHistory(
  chart: TvChart,
  adjust: "adj" | "unadj" = "adj",
): Promise<{ note: string | null; bars: number; lastDate: string | null; lastVol: number | null }> {
  const symbol = normalizeSymbol(chart.symbol());
  const resolution = chart.resolution();
  // Lightweight check (countback=30 for daily) instead of re-downloading 4000 bars —
  // TradingView's own getBars() handles full historical data once.
  const params = new URLSearchParams({
    symbol,
    resolution,
    countback: resolution === "1D" ? "500" : "30",
    adjust,
  });
  const res = await fetch(`/api/chart/udf/history?${params}`, {
    cache: "no-store",
    credentials: "include",
  });
  if (!res.ok) return { note: null, bars: -1, lastDate: null, lastVol: null };
  const data = (await res.json()) as { s?: string; t?: number[]; v?: number[]; lastMinuteAt?: number; incomplete?: boolean };
  const times = Array.isArray(data.t) ? data.t.map(Number).filter(Number.isFinite) : [];
  const vols = Array.isArray(data.v) ? data.v.map(Number) : [];
  if (!times.length) return { note: `No stored bars for ${symbol}.`, bars: 0, lastDate: null, lastVol: null };
  const last = times[times.length - 1];
  const lastVol = vols.length ? (Number.isFinite(vols[vols.length - 1]) ? vols[vols.length - 1] : null) : null;
  const first = times[0];
  const step = times.length > 1 ? (last - first) / (times.length - 1) : 86_400;
  const intraday = /^\d+$/.test(resolution);
  const staleAfter = intraday ? 3 * 86_400 : 45 * 86_400;
  const age = Date.now() / 1000 - last;
  const date = new Date(last * 1000).toLocaleDateString("en-CA", { timeZone: "Asia/Kathmandu" });
  const count = times.length;
  // Always frame the recent bars with breathing room on the right so the latest
  // candle and volume bar are never jammed against the price scale.
  // Frame the recent bars so the last candle sits near the right edge with
  // a little breathing room. Use the actual span of the fetched bars (not
  // step*90, which over-zooms out when weekends create gaps between bars).
  // Bar timestamps in the chart are UTC-shifted (NPT + 5:45) so the chart's
  // UTC axis displays the correct NPT date. Adjust the visible-range bounds
  // by the same offset.
  // Show a comfortable slice of the newest bars so candles are not crowded
  // on either mobile or desktop. Older bars load when the user scrolls.
  const visibleBars = Math.min(times.length, 40);
  const firstVisible = times[times.length - visibleBars];
  const NPT_OFFSET = 5 * 3600 + 45 * 60;
  const from = firstVisible + NPT_OFFSET;
  const to = last + NPT_OFFSET + Math.max(step, 86_400) * 2;
  try {
    chart.setVisibleRange({ from: Math.floor(from), to: Math.ceil(to) });
  } catch {
    /* the widget may reject a range before it has bars */
  }
  // An intraday series that stopped before the session ended must say so. The
  // last candle stays real, but it is not the current price, and the daily bar
  // may carry a different close.
  if (intraday && data.incomplete && data.lastMinuteAt) {
    const hm = new Date(Number(data.lastMinuteAt) * 1000).toLocaleTimeString("en-GB", {
      timeZone: "Asia/Kathmandu",
      hour: "2-digit",
      minute: "2-digit",
    });
    return {
      note: `${symbol}: ${resolution}m data stops at ${hm} NPT. The session is not complete in the database, so the daily close can differ from this last candle.`,
      bars: count,
      lastDate: date,
      lastVol,
    };
  }
  if (age < staleAfter) return { note: null, bars: count, lastDate: date, lastVol };
  const note = count < 5
    ? `${symbol}: only ${count} stored bar${count === 1 ? "" : "s"} (last ${date}).`
    : `${symbol}: latest stored bar is ${date}. Showing history up to that day.`;
  return { note, bars: count, lastDate: date, lastVol };
}

async function drawSrLevels(chart: TvChart, time: number, levels: SrLevel[]): Promise<number> {
  if (!levels.length) return 0;
  await Promise.all(
    levels.map((point) =>
      chart
        .createShape(
          { time, price: point.price },
          {
            shape: "horizontal_line",
            text: point.text,
            overrides: {
              linecolor: point.color,
              linewidth: 1,
              linestyle: 2,
              showLabel: true,
              textColor: point.color,
              fontSize: 10,
              transparency: 10,
            },
          },
        )
        .catch(() => ""),
    ),
  );
  return levels.length;
}


export default function TradingViewAdvancedChart({
  symbol: initialSymbol = "NEPSE INDEX",
  interval: initialInterval = "1D",
  headerBadge,
}: {
  symbol?: string;
  interval?: string;
  /** Optional live index chip shown on the right of the header row. */
  headerBadge?: React.ReactNode;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<TvChart | null>(null);
  const datafeedRef = useRef<NepseDatafeed | null>(null);
  const srRef = useRef<SrSettings>({ lookback: 240, sensitivity: 3 });
  // Actively mount the single shared WebSocket/SSE stream on /chart so
  // NepseDatafeed receives live ticks directly without polling.
  const stream = useMarketStream();
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [loadingBars, setLoadingBars] = useState(false);
  const [lastBarMeta, setLastBarMeta] = useState<{ date: string | null; vol: number | null; close: number | null; pct: number | null }>({
    date: null,
    vol: null,
    close: null,
    pct: null,
  });
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState<{ label: string; at: string | null; active: boolean }>({
    label: "Connecting",
    at: null,
    active: false,
  });
  const [activeSym, setActiveSym] = useState(() => normalizeSymbol(initialSymbol));
  const [srOpen, setSrOpen] = useState(false);
  const [srBusy, setSrBusy] = useState(false);
  const [autoSr, setAutoSr] = useState(true);
  const [srCount, setSrCount] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [dataNote, setDataNote] = useState<string | null>(null);
  const [sparseBars, setSparseBars] = useState(false);
  const [rebuildKey, setRebuildKey] = useState(0);
  const [adjustMode, setAdjustMode] = useState<"adj" | "unadj">(() => {
    try {
      const v = window.localStorage.getItem("av-adjust-mode");
      return v === "unadj" ? "unadj" : "adj";
    } catch {
      return "adj";
    }
  });

  const adjustModeRef = useRef<"adj" | "unadj">(adjustMode);
  useEffect(() => {
    adjustModeRef.current = adjustMode;
    try {
      window.localStorage.setItem("av-adjust-mode", adjustMode);
    } catch {
      /* storage can be unavailable */
    }
    // Smooth in-place switch: update the datafeed and refresh bars without
    // destroying and reloading the entire TradingView iframe.
    if (datafeedRef.current && chartRef.current) {
      datafeedRef.current.setAdjustMode(adjustMode);
      setLoadingBars(true);
      try {
        chartRef.current.resetData?.();
      } catch {
        /* ignore */
      }
      void focusStoredHistory(chartRef.current, adjustMode)
        .then((result) => {
          setDataNote(result.note);
          setSparseBars(result.bars === 0 || result.bars === 1);
          setLastBarMeta((prev) => ({ date: result.lastDate ?? prev.date, vol: result.lastVol ?? prev.vol, close: prev.close, pct: prev.pct }));
        })
        .catch(() => undefined)
        .finally(() => setLoadingBars(false));
    }
  }, [adjustMode]);
  const [showAdjustmentBottom, setShowAdjustmentBottom] = useState(true);
  const [srDraft, setSrDraft] = useState<SrSettings>({ lookback: 240, sensitivity: 3 });
  const autoSrRef = useRef(true);

  useEffect(() => {
    const saved = readSrSettings();
    srRef.current = saved;
    setSrDraft(saved);
  }, []);

  // Header status reflects the live market socket directly.
  useEffect(() => {
    const update = () => {
      let session = "closed";
      try {
        session = getMarketSession(getNPTNow());
      } catch {
        /* keep closed */
      }
      const open = session === "open" || session === "pre-open";
      const fresh = Boolean(stream.connected && stream.lastMessageAt && Date.now() - stream.lastMessageAt < 90_000);
      const label = !open ? "Market closed" : fresh ? `Live (${stream.transport === "websocket" ? "WS" : "SSE"})` : stream.connected ? "Waiting for ticks" : "Reconnecting";
      const at = stream.lastMessageAt ? NPT_CLOCK.format(new Date(stream.lastMessageAt)) : null;
      setLive({ label, at, active: open && fresh });
    };
    update();
    const id = window.setInterval(update, 5_000);
    return () => window.clearInterval(id);
  }, [stream.connected, stream.lastMessageAt, stream.transport]);


  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let disposed = false;
    let widget: TvWidget | null = null;
    // Remove any leftover TradingView instance from a previous mount/reload
    // before creating a new one.
    try {
      const prev = (window as unknown as { tvWidget?: TvWidget }).tvWidget;
      if (prev) {
        prev.remove?.();
        delete (window as unknown as { tvWidget?: TvWidget }).tvWidget;
      }
    } catch {
      /* ignore */
    }
    let ready = false;
    // Symbols with very few stored bars (a debenture that never traded) make
    // the library keep asking for older history, so its ready callback can be
    // late. The chart object already works by then: show it and stop the
    // spinner instead of hiding a usable chart.
    const readyFallback = window.setTimeout(() => {
      if (disposed || ready || !widget) return;
      try {
        chartRef.current = widget.activeChart();
        ready = true;
        setStatus("ready");
        void focusStoredHistory(chartRef.current, adjustModeRef.current)
          .then((result) => {
            if (disposed) return;
            setDataNote(result.note);
            setSparseBars(result.bars === 0 || result.bars === 1);
            setLastBarMeta((prev) => ({ date: result.lastDate ?? prev.date, vol: result.lastVol ?? prev.vol, close: prev.close, pct: prev.pct }));
          })
          .catch(() => undefined);
      } catch {
        /* not ready yet */
      }
    }, 4_000);
    setStatus("loading");
    setError(null);
    chartRef.current = null;
    mark("tv:init-start");

          const timeout = window.setTimeout(() => {
      if (!disposed && !ready) {
        setStatus("error");
        setError("The chart library did not become ready. Check the network and reload.");
      }
    }, 30_000);

    void (async () => {
      try {
        // Always start the advanced (licensed) TradingView chart, automatically.
        // There is no lightweight fallback any more.
        await loadLibrary();
        mark("tv:library-loaded");
        if (disposed || !window.TradingView) return;

        const datafeed = new NepseDatafeed(adjustModeRef.current, {
          onLoadingChange: (loading) => {
            if (!disposed) setLoadingBars(loading);
          },
          onBarUpdate: ({ bar, pct }) => {
            if (disposed) return;
            const d = new Date(bar.time).toLocaleDateString("en-CA", { timeZone: "Asia/Kathmandu" });
            setLastBarMeta({
              date: d,
              vol: bar.volume != null && Number.isFinite(bar.volume) && bar.volume > 0 ? bar.volume : null,
              close: Number.isFinite(bar.close) ? bar.close : null,
              pct: pct != null && Number.isFinite(pct) ? pct : null,
            });
          },
        });
        datafeedRef.current = datafeed;
        const options: Record<string, unknown> = {
          container: host,
          library_path: "/charting_library/",
          datafeed,
          symbol: normalizeSymbol(initialSymbol),
          interval: initialInterval,
          locale: "en",
          timezone: "Asia/Kathmandu",
          theme: "light",
          autosize: true,
          withdateranges: true,
          // Balanced layout: clear candles + dedicated lower Volume pane with
          // breathing room on the right edge so the latest bar is crisp.
          volumePaneSize: window.matchMedia("(max-width: 640px)").matches ? "medium" : "large",
          timeScale: {
            rightOffset: 6,
            barSpacing: 3,
            minBarSpacing: 0.5,
            maxBarSpacing: 40,
          },
          overrides: {
            "mainSeriesProperties.candleStyle.upColor": "#008000",
            "mainSeriesProperties.candleStyle.downColor": "#FF0000",
            "mainSeriesProperties.candleStyle.borderUpColor": "#008000",
            "mainSeriesProperties.candleStyle.borderDownColor": "#FF0000",
            "mainSeriesProperties.candleStyle.wickUpColor": "#008000",
            "mainSeriesProperties.candleStyle.wickDownColor": "#FF0000",
            "mainSeriesProperties.hollowCandleStyle.upColor": "#008000",
            "mainSeriesProperties.hollowCandleStyle.downColor": "#FF0000",
            "mainSeriesProperties.hollowCandleStyle.borderUpColor": "#008000",
            "mainSeriesProperties.hollowCandleStyle.borderDownColor": "#FF0000",
            "mainSeriesProperties.hollowCandleStyle.wickUpColor": "#008000",
            "mainSeriesProperties.hollowCandleStyle.wickDownColor": "#FF0000",
            "mainSeriesProperties.barStyle.upColor": "#008000",
            "mainSeriesProperties.barStyle.downColor": "#FF0000",
            "paneProperties.background": "#FFFFFF",
            "paneProperties.backgroundType": "solid",
            "paneProperties.vertGridProperties.color": "#EEF2F7",
            "paneProperties.horzGridProperties.color": "#EEF2F7",
            "paneProperties.crossHairProperties.color": "#64748B",
            "scalesProperties.textColor": "#334155",
            "scalesProperties.lineColor": "#CBD5E1",
            "scalesProperties.fontSize": 11,
          },
          studies_overrides: {
            "volume.volume.color.0": "#FF0000",
            "volume.volume.color.1": "#008000",
            "volume.volume.transparency": 0,
            "volume.precision": 2,
            "volume.volume.lineWidth": 2,
          },
          // This library build reads hide_left_toolbar; the older name is kept
          // for other builds.
          hide_left_toolbar: false,
          hide_side_toolbar: false,
          hide_top_toolbar: false,
          allow_symbol_change: true,
          details: true,
          hotlist: false,
          calendar: false,
          auto_save_delay: 1,
          disabled_features: [
            "show_news_button",
            // Move the Volume indicator off the price pane and into its own
            // lower pane. With this disabled, the auto-created Volume indicator
            // is placed on a separate pane instead of overlaying the candles.
            "volume_force_overlay",
          ],
          enabled_features: [
            "side_toolbar_in_fullscreen_mode",
            "header_in_fullscreen_mode",
            // Make sure the library auto-creates the Volume indicator on chart
            // init and on symbol/resolution change.
            "create_volume_indicator_by_default",
            "create_volume_indicator_by_default_once",
            // Load the engine in a same-origin iframe (sameorigin.html) instead
            // of a blob: iframe. Some browsers/shells block blob iframes, which
            // left the chart stuck on "Loading".
            "iframe_loading_same_origin",
          ],
          loading_screen: { backgroundColor: "#ffffff", foregroundColor: "#0866E8" },
        };

        widget = new window.TradingView.widget(options);
        // Standard integration handle: other app code and support tools can
        // read the chart without guessing at the library instance.
        window.tvWidget = widget;
        const handleChartReady = () => {
          if (disposed || !widget) return;
          ready = true;
          window.clearTimeout(timeout);
          let chart: TvChart;
          try {
            chart = widget.activeChart();
            chartRef.current = chart;
          } catch {
            setStatus("ready");
            return;
          }
          setStatus("ready");
          try {
            chart.setBarSpacing?.(10);
          } catch {
            /* spacing is cosmetic */
          }
          // Guarantee the lower Volume pane exists (with Billion/Million/K
          // formatting natively from TradingView) without creating duplicates.
          const ensureVolumeStudy = () => {
            if (disposed) return;
            try {
              const existing = chart.getAllStudies?.() ?? [];
              if (!existing.some((s) => /volume/i.test(s.name))) {
                void chart.createStudy("Volume", false, false, { "volume.volume.color.0": "#FF0000", "volume.volume.color.1": "#008000" }).catch(() => undefined);
              }
            } catch {
              /* optional */
            }
          };
          window.setTimeout(ensureVolumeStudy, 400);
          const refreshNote = () => {
            try {
              setActiveSym(normalizeSymbol(chart.symbol()));
            } catch {
              /* ignore */
            }
            void focusStoredHistory(chart, adjustModeRef.current)
              .then((result) => {
                if (disposed) return;
                setDataNote(result.note);
                setSparseBars(result.bars === 0 || result.bars === 1);
                setLastBarMeta((prev) => ({ date: result.lastDate ?? prev.date, vol: result.lastVol ?? prev.vol, close: prev.close, pct: prev.pct }));
              })
              .catch(() => undefined);
          };
          window.setTimeout(refreshNote, 2000);
          try {
            chart.onSymbolChanged().subscribe(null, refreshNote);
            chart.onIntervalChanged().subscribe(null, refreshNote);
          } catch {
            /* subscriptions are optional */
          }
        };
        if (typeof (widget as unknown as { chartReady?: () => Promise<void> }).chartReady === "function") {
          (widget as unknown as { chartReady: () => Promise<void> })
            .chartReady()
            .then(handleChartReady)
            .catch((e) => {
              if (disposed) return;
              window.clearTimeout(timeout);
              setStatus("error");
              setError((e as Error)?.message ?? "The chart engine did not become ready.");
            });
        } else {
          widget.onChartReady(handleChartReady);
        }
      } catch (e) {
        if (disposed) return;
        window.clearTimeout(timeout);
        setStatus("error");
        setError((e as Error)?.message ?? "The chart could not start.");
      }
    })();

    return () => {
      disposed = true;
      window.clearTimeout(timeout);
      window.clearTimeout(readyFallback);
      chartRef.current = null;
      datafeedRef.current = null;
      if (window.tvWidget === widget) delete window.tvWidget;
      try {
        widget?.remove();
      } catch {
        /* already removed */
      }
    };
  }, [initialSymbol, initialInterval, rebuildKey]);


  return (
    <div className="flex h-[100dvh] min-h-0 flex-1 flex-col bg-white text-[#10264B]">
      <header className="chart-toolbar flex h-[44px] shrink-0 items-center gap-2 overflow-x-hidden border-b border-[#DCE6F5] bg-white px-2">
        <a
          href="/dashboard"
          className="grid h-8 w-8 shrink-0 place-items-center rounded-[6px] border border-[#DCE6F5] bg-[#F4F8FF] text-sm font-bold text-[#10264B] hover:bg-[#EAF2FF]"
          aria-label="Back to dashboard"
        >
          ←
        </a>
        <Logo size={24} className="hidden min-[400px]:inline-flex" />
        <span className="max-w-[88px] shrink-0 truncate whitespace-nowrap rounded bg-[#EAF2FF] px-2 py-0.5 text-[11px] font-bold text-[#0757C8]">
          {activeSym}
        </span>
        {lastBarMeta.vol != null && (
          <span
            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-[#DCE6F5] bg-[#F8FBFF] px-1.5 py-0.5 text-[10.5px] font-bold text-[#10264B]"
            title={lastBarMeta.date ? `Volume on ${lastBarMeta.date} (raw: ${Math.round(lastBarMeta.vol).toLocaleString("en-US")})` : undefined}
          >
            <span className="text-[#526581]">Vol</span>
            <span>{fmtVol(lastBarMeta.vol)}</span>
            {lastBarMeta.date && <span className="hidden text-[9.5px] font-medium text-[#64748B] sm:inline">· {lastBarMeta.date.slice(5)}</span>}
          </span>
        )}
        {lastBarMeta.pct != null && (
          <span
            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded px-1.5 py-0.5 text-[10.5px] font-bold"
            style={{
              background: lastBarMeta.pct >= 0 ? "var(--positive-soft)" : "var(--negative-soft, #FDECEC)",
              color: lastBarMeta.pct >= 0 ? "var(--positive)" : "var(--negative, #DC2626)",
            }}
            title="Day change from previous close (refreshes with each live tick)"
          >
            {lastBarMeta.pct >= 0 ? "+" : ""}{lastBarMeta.pct.toFixed(2)}%
          </span>
        )}
        {loadingBars && status === "ready" && (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#EAF2FF] px-2 py-0.5 text-[10px] font-semibold text-[#0757C8]">
            <span className="h-2 w-2 animate-spin rounded-full border border-[#0866E8] border-t-transparent" />
            Syncing…
          </span>
        )}

        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          {headerBadge}
          <span
            className="flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10.5px] font-bold"
            style={
              live.active
                ? { background: "var(--positive-soft)", color: "var(--positive)" }
                : { background: "var(--blue-050)", color: "var(--text-secondary)" }
            }
          >
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{ background: live.active ? "var(--positive)" : "var(--text-muted)" }}
            />
            {live.label}
            {live.at ? ` · ${live.at}` : ""}
          </span>
          <button
            type="button"
            title="Show adjusted prices"
            aria-pressed={adjustMode === "adj"}
            onClick={() => setAdjustMode("adj")}
            className={`grid h-7 min-w-[64px] place-items-center rounded-[6px] border px-1 text-[10px] font-bold sm:min-w-[80px] sm:text-[10.5px] ${adjustMode === "adj" ? "border-[#0866E8] bg-[#0866E8] text-white" : "border-[#DCE6F5] bg-[#F4F8FF] text-[#526581] hover:bg-[#EAF2FF] hover:text-[#10264B]"}`}
          >
            <span className="sm:hidden">Adj</span>
            <span className="hidden sm:inline">Adjusted</span>
          </button>
          <button
            type="button"
            title="Show unadjusted prices"
            aria-pressed={adjustMode === "unadj"}
            onClick={() => setAdjustMode("unadj")}
            className={`grid h-7 min-w-[64px] place-items-center rounded-[6px] border px-1 text-[10px] font-bold sm:min-w-[80px] sm:text-[10.5px] ${adjustMode === "unadj" ? "border-[#0866E8] bg-[#0866E8] text-white" : "border-[#DCE6F5] bg-[#F4F8FF] text-[#526581] hover:bg-[#EAF2FF] hover:text-[#10264B]"}`}
          >
            <span className="sm:hidden">Raw</span>
            <span className="hidden sm:inline">Unadjusted</span>
          </button>
          <button
            type="button"
            title="Fullscreen"
            aria-label="Toggle fullscreen"
            onClick={() => {
              try {
                if (!document.fullscreenElement) document.documentElement.requestFullscreen?.();
                else document.exitFullscreen?.();
              } catch { /* ignore */ }
            }}
            className="grid h-7 w-7 place-items-center rounded-[6px] border border-[#DCE6F5] bg-[#F4F8FF] text-[#526581] hover:bg-[#EAF2FF] hover:text-[#10264B]"
          >
            <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M8 3H5a2 2 0 00-2 2v3m18 0V5a2 2 0 00-2-2h-3m0 18h3a2 2 0 002-2v-3M3 16v3a2 2 0 002 2h3" />
            </svg>
          </button>
        </div>
      </header>

      <div className="relative min-h-0 flex-1">
        <div
          ref={hostRef}
          className="absolute inset-0 overscroll-contain [&_iframe]:!h-full [&_iframe]:!w-full"
          style={{ transition: "none" }}
          aria-label={`${CHART_NAME} — ${SECTION_NAME}`}
        />

        {status === "loading" && (
          <div className="absolute inset-0 z-20 grid place-items-center bg-white">
            <div className="text-center">
              <div className="mx-auto h-9 w-9 animate-spin rounded-full border-2 border-[#DCE6F5] border-t-[#0866E8]" />
              <p className="mt-3 text-xs font-semibold text-[#526581]">Loading {CHART_NAME}…</p>
            </div>
          </div>
        )}

        {status === "error" && (
          <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 bg-white px-6 text-center">
            <p className="text-sm font-bold text-[#10264B]">Chart could not start</p>
            {error && <p className="max-w-md text-xs text-[#526581]">{error}</p>}
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => setRebuildKey((k) => k + 1)}
                className="rounded-[8px] bg-[#0866E8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0757C8]"
              >
                Retry Chart
              </button>
            </div>
          </div>
        )}

        <button
          type="button"
          title="Refresh chart"
          aria-label="Refresh chart"
          onClick={() => setRebuildKey((k) => k + 1)}
          className="absolute bottom-4 left-1/2 z-30 grid h-9 w-9 -translate-x-1/2 place-items-center rounded-full border border-[#DCE6F5] bg-white text-[#0866E8] shadow-md hover:bg-[#F4F8FF]"
        >
          <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M21 12a9 9 0 1 1-2.64-6.36" />
            <path d="M21 3v6h-6" />
          </svg>
        </button>
      </div>
    </div>
  );
}
