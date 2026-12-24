"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Logo } from "@/components/Logo";
import { NepseDatafeed, normalizeSymbol } from "@/lib/tradingview/datafeed";
import { getCustomIndicators, ZL_MACD_NAME_KEY, ZL_MACD_STUDY, VWMO_STUDY } from "@/lib/tradingview/studies";
import { findSwingLevels, type SwingBar } from "@/lib/tradingview/supportResistance";
import { getUnifiedStreamState } from "@/lib/useMarketStream";
import { getMarketSession, getNPTNow } from "@/lib/market-hours";

type TvSubscription = {
  subscribe(scope: unknown, cb: () => void): void;
  unsubscribe(scope: unknown, cb: () => void): void;
};

type TvChart = {
  symbol(): string;
  resolution(): string;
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
  watermark?(): {
    tickerVisibility(): { setValue(value: boolean): void };
    intervalVisibility(): { setValue(value: boolean): void };
    descriptionVisibility(): { setValue(value: boolean): void };
  };
};

type TvWidget = {
  onChartReady(cb: () => void): void;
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

function zlDisplayName(): string {
  try {
    return window.localStorage.getItem(ZL_MACD_NAME_KEY)?.trim() || ZL_MACD_STUDY;
  } catch {
    return ZL_MACD_STUDY;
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

async function fetchSwingBars(symbol: string, resolution: string, lookback: number, sensitivity: number): Promise<Array<SwingBar & { time: number }>> {
  const countback = Math.min(2000, Math.max(150, lookback + sensitivity * 4 + 20));
  const params = new URLSearchParams({
    symbol,
    resolution,
    countback: String(countback),
    adjust: "adj",
  });
  const res = await fetch(`/api/chart/udf/history?${params}`, { cache: "no-store" });
  if (!res.ok) return [];
  const data = (await res.json()) as Record<string, unknown>;
  if (data?.s !== "ok") return [];
  const t = Array.isArray(data.t) ? (data.t as number[]) : [];
  const h = Array.isArray(data.h) ? (data.h as number[]) : [];
  const l = Array.isArray(data.l) ? (data.l as number[]) : [];
  const c = Array.isArray(data.c) ? (data.c as number[]) : [];
  const bars: Array<SwingBar & { time: number }> = [];
  for (let i = 0; i < t.length; i++) {
    const high = Number(h[i]);
    const low = Number(l[i]);
    const close = Number(c[i]);
    if (![high, low, close].every((n) => Number.isFinite(n) && n > 0)) continue;
    bars.push({ time: Number(t[i]), high, low, close });
  }
  return bars;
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

async function ensureSupportResistance(chart: TvChart, settings: SrSettings, force: boolean): Promise<number> {
  const existing = avShapeIds(chart);
  const symbol = normalizeSymbol(chart.symbol());
  const resolution = chart.resolution();
  const saved = readSrState();
  const sameContext = saved?.symbol === symbol && saved?.resolution === resolution && saved.levels.length > 0;

  // A refresh restores the drawings. Re-apply our saved prices on top, because
  // the library's own layout save may lag behind a drag.
  if (!force && existing.length) {
    if (sameContext && saved) {
      for (const id of existing) {
        try {
          const text = String(chart.getShapeById(id).getProperties().text ?? "");
          const target = saved.levels.find((l) => levelKey(l.text) === levelKey(text));
          const point = chart.getShapeById(id).getPoints()[0];
          if (target && point) chart.getShapeById(id).setPoints([{ time: point.time, price: target.price }]);
        } catch {
          /* one shape must not block the rest */
        }
      }
    }
    saveSrState(chart);
    return existing.length;
  }

  for (const id of existing) {
    try {
      chart.removeEntity(id);
    } catch {
      /* already removed */
    }
  }
  const bars = await fetchSwingBars(symbol, resolution, settings.lookback, settings.sensitivity);
  if (!bars.length) return 0;
  const last = bars[bars.length - 1];
  const levels: SrLevel[] = sameContext && saved
    ? saved.levels
    : (() => {
        const swing = findSwingLevels(bars, settings.lookback, settings.sensitivity);
        return [
          ...swing.resistances.map((price, i) => ({ price, text: `${AV_PREFIX} R${i + 1} ${price.toFixed(2)}`, color: "#C62828" })),
          ...swing.supports.map((price, i) => ({ price, text: `${AV_PREFIX} S${i + 1} ${price.toFixed(2)}`, color: "#087A50" })),
        ];
      })();
  const count = await drawSrLevels(chart, last.time, levels);
  saveSrState(chart);
  return count;
}

export default function TradingViewAdvancedChart({
  symbol: initialSymbol = "NEPSE INDEX",
  interval: initialInterval = "1D",
}: {
  symbol?: string;
  interval?: string;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<TvChart | null>(null);
  const srRef = useRef<SrSettings>({ lookback: 240, sensitivity: 3 });
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState<{ label: string; at: string | null }>({ label: "Connecting", at: null });
  const [srOpen, setSrOpen] = useState(false);
  const [srBusy, setSrBusy] = useState(false);
  const [autoSr, setAutoSr] = useState(true);
  const [srCount, setSrCount] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [rebuildKey, setRebuildKey] = useState(0);
  const [srDraft, setSrDraft] = useState<SrSettings>({ lookback: 240, sensitivity: 3 });
  const autoSrRef = useRef(true);

  useEffect(() => {
    const saved = readSrSettings();
    srRef.current = saved;
    setSrDraft(saved);
  }, []);

  // Footer status is real: it reads the same market socket the datafeed uses.
  useEffect(() => {
    const update = () => {
      const state = getUnifiedStreamState();
      let session = "closed";
      try {
        session = getMarketSession(getNPTNow());
      } catch {
        /* keep closed */
      }
      const open = session === "open" || session === "pre-open";
      const fresh = Boolean(state?.connected && state.lastMessageAt && Date.now() - state.lastMessageAt < 90_000);
      const label = !open ? "Market closed" : fresh ? "Live" : state?.connected ? "Waiting for ticks" : "Reconnecting";
      const at = state?.lastMessageAt ? NPT_CLOCK.format(new Date(state.lastMessageAt)) : null;
      setLive({ label, at });
    };
    update();
    const id = window.setInterval(update, 5_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let disposed = false;
    let widget: TvWidget | null = null;
    let ready = false;
    let autoTimer: number | null = null;
    let studyTimer: number | null = null;
    let symbolSub: TvSubscription | null = null;
    let intervalSub: TvSubscription | null = null;
    let symbolHandler: (() => void) | null = null;
    let intervalHandler: (() => void) | null = null;
    let stopSrSave: (() => void) | null = null;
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
        await loadLibrary();
        mark("tv:library-loaded");
        if (disposed || !window.TradingView) return;

        const datafeed = new NepseDatafeed();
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
          fullscreen: true,
          withdateranges: true,
          hide_side_toolbar: false,
          allow_symbol_change: true,
          details: true,
          hotlist: false,
          calendar: false,
          auto_save_delay: 1,
          custom_indicators_getter: getCustomIndicators,
          disabled_features: ["show_news_button"],
          enabled_features: ["side_toolbar_in_fullscreen_mode", "header_in_fullscreen_mode"],
          loading_screen: { backgroundColor: "#ffffff", foregroundColor: "#64748b" },
          overrides: {
            "paneProperties.background": "#ffffff",
            "paneProperties.backgroundType": "solid",
            "paneProperties.vertGridProperties.color": "#e5e7eb",
            "paneProperties.horzGridProperties.color": "#e5e7eb",
            "scalesProperties.textColor": "#475569",
            "scalesProperties.lineColor": "#cbd5e1",
            "mainSeriesProperties.candleStyle.upColor": "#087A50",
            "mainSeriesProperties.candleStyle.downColor": "#C62828",
            "mainSeriesProperties.candleStyle.borderUpColor": "#087A50",
            "mainSeriesProperties.candleStyle.borderDownColor": "#C62828",
            "mainSeriesProperties.candleStyle.wickUpColor": "#087A50",
            "mainSeriesProperties.candleStyle.wickDownColor": "#C62828",
          },
        };

        widget = new window.TradingView.widget(options);
        // Standard integration handle: other app code and support tools can
        // read the chart without guessing at the library instance.
        window.tvWidget = widget;
        widget.onChartReady(() => {
          if (disposed || !widget) return;
          ready = true;
          window.clearTimeout(timeout);
          mark("tv:chart-ready");
          try {
            performance.measure("tv:startup", "tv:init-start", "tv:chart-ready");
          } catch {
            /* ignore */
          }
          let chart: TvChart;
          try {
            chart = widget.activeChart();
            chartRef.current = chart;
          } catch {
            setStatus("ready");
            return;
          }
          setStatus("ready");

          // The logo is the watermark; hide the default symbol text so the two
          // do not fight over the centre of the price pane.
          try {
            chart.watermark?.().tickerVisibility().setValue(false);
            chart.watermark?.().intervalVisibility().setValue(false);
            chart.watermark?.().descriptionVisibility().setValue(false);
          } catch {
            /* older library: keep the default text */
          }

          // The library does not restore custom studies from its layout, so
          // keep our own small list and add them back after every load.
          studyTimer = window.setTimeout(() => {
            if (disposed) return;
            void (async () => {
              for (const saved of readSavedStudies()) {
                const display = saved.name === ZL_MACD_STUDY ? zlDisplayName() : saved.name;
                const exists = chart.getAllStudies().some((s) => s.name === saved.name || s.name === display);
                if (exists) continue;
                try {
                  await chart.createStudy(display, false, false, saved.inputs);
                } catch {
                  await chart.createStudy(saved.name, false, false, saved.inputs).catch(() => undefined);
                }
              }
            })();
          }, 1000);

          if (autoSrRef.current && !avShapeIds(chart).length) {
            autoTimer = window.setTimeout(() => {
              if (disposed) return;
              void ensureSupportResistance(chart, srRef.current, false)
                .then((n) => setSrCount(n))
                .catch(() => undefined);
            }, 1200);
          }

          // Keep our own copy of the line prices so a drag survives a refresh
          // even if the library's layout save is late or unavailable.
          const saveSr = () => saveSrState(chart);
          const srTimer = window.setInterval(saveSr, 2000);
          window.addEventListener("beforeunload", saveSr);
          const onHide = () => {
            if (document.visibilityState === "hidden") saveSr();
          };
          document.addEventListener("visibilitychange", onHide);
          stopSrSave = () => {
            window.clearInterval(srTimer);
            window.removeEventListener("beforeunload", saveSr);
            document.removeEventListener("visibilitychange", onHide);
          };

          const redraw = () => {
            if (!autoSrRef.current) return;
            window.setTimeout(() => {
              if (disposed) return;
              void ensureSupportResistance(chart, srRef.current, true)
                .then((n) => setSrCount(n))
                .catch(() => undefined);
            }, 450);
          };
          try {
            symbolHandler = redraw;
            intervalHandler = redraw;
            symbolSub = chart.onSymbolChanged();
            symbolSub.subscribe(null, symbolHandler);
            intervalSub = chart.onIntervalChanged();
            intervalSub.subscribe(null, intervalHandler);
          } catch {
            /* subscriptions are optional */
          }
        });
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
      if (autoTimer) window.clearTimeout(autoTimer);
      if (studyTimer) window.clearTimeout(studyTimer);
      stopSrSave?.();
      try {
        if (symbolSub && symbolHandler) symbolSub.unsubscribe(null, symbolHandler);
      } catch {
        /* ignore */
      }
      try {
        if (intervalSub && intervalHandler) intervalSub.unsubscribe(null, intervalHandler);
      } catch {
        /* ignore */
      }
      chartRef.current = null;
      if (window.tvWidget === widget) delete window.tvWidget;
      try {
        widget?.remove();
      } catch {
        /* already removed */
      }
    };
  }, [initialSymbol, initialInterval, rebuildKey]);

  const addStudy = useCallback(async (name: string, inputs: Record<string, unknown>) => {
    const chart = chartRef.current;
    if (!chart) return;
    setNotice(null);
    try {
      const display = name === ZL_MACD_STUDY ? zlDisplayName() : name;
      const exists = chart.getAllStudies().some((study) => study.name === name || study.name === display);
      if (exists) {
        setNotice(`${name} is already on the chart.`);
        return;
      }
      await chart.createStudy(display, false, false, inputs);
      saveStudyConfig({ name, inputs });
      setNotice(`${name} added. Use its gear icon to change the parameters.`);
    } catch (e) {
      setNotice((e as Error)?.message ?? `Could not add ${name}.`);
    }
  }, []);

  const applySr = useCallback(async (next: SrSettings) => {
    const chart = chartRef.current;
    if (!chart) return;
    setSrBusy(true);
    setNotice(null);
    try {
      srRef.current = next;
      window.localStorage.setItem(SR_KEY, JSON.stringify(next));
      const count = await ensureSupportResistance(chart, next, true);
      setSrCount(count);
      setNotice(count ? `${count} support/resistance lines drawn. Drag any line to adjust it.` : "No swing levels found in this range.");
    } finally {
      setSrBusy(false);
    }
  }, []);

  const clearSr = useCallback(() => {
    const chart = chartRef.current;
    if (!chart) return;
    for (const id of avShapeIds(chart)) {
      try {
        chart.removeEntity(id);
      } catch {
        /* already removed */
      }
    }
    setSrCount(0);
    try {
      window.localStorage.removeItem(SR_STATE_KEY);
    } catch {
      /* ignore */
    }
    setNotice("Automatic support/resistance lines removed.");
  }, []);

  const toggleAutoSr = useCallback(() => {
    const next = !autoSrRef.current;
    autoSrRef.current = next;
    setAutoSr(next);
    if (!next) {
      const chart = chartRef.current;
      if (chart) {
        for (const id of avShapeIds(chart)) {
          try {
            chart.removeEntity(id);
          } catch {
            /* ignore */
          }
        }
      }
      setSrCount(0);
      try {
        window.localStorage.removeItem(SR_STATE_KEY);
      } catch {
        /* ignore */
      }
    } else {
      const chart = chartRef.current;
      if (chart) {
        void ensureSupportResistance(chart, srRef.current, true)
          .then((n) => setSrCount(n))
          .catch(() => undefined);
      }
    }
  }, []);

  const renameZlMacd = useCallback(() => {
    const current = (() => {
      try {
        return window.localStorage.getItem(ZL_MACD_NAME_KEY) || ZL_MACD_STUDY;
      } catch {
        return ZL_MACD_STUDY;
      }
    })();
    const next = window.prompt("Display name for Zero Lag MACD", current)?.trim();
    if (!next || next === current) return;
    try {
      window.localStorage.setItem(ZL_MACD_NAME_KEY, next);
    } catch {
      setNotice("Could not save the name in this browser.");
      return;
    }
    setNotice(`Renamed to ${next}. The chart reloads and restores the indicators.`);
    setRebuildKey((k) => k + 1);
  }, []);

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-white text-slate-900">
      <header className="flex flex-wrap items-center justify-between gap-1.5 border-b border-slate-200 px-3 py-1.5">
        <div className="flex min-w-0 items-center gap-2">
          <a href="/dashboard" className="text-sm font-bold text-slate-500 hover:text-slate-900" aria-label="Back to dashboard">
            ←
          </a>
          <Logo size={30} />
          <h1 className="truncate text-sm font-extrabold tracking-tight">{SECTION_NAME}</h1>
          <span className="hidden rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 sm:inline">
            {CHART_NAME}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <button type="button" onClick={() => void addStudy(ZL_MACD_STUDY, { fast: 12, slow: 26, signal: 9 })} className="rounded-md border border-slate-300 px-2 py-1 text-[10px] font-bold text-slate-700 hover:bg-slate-100">
            + Zero Lag MACD
          </button>
          <button type="button" onClick={() => void addStudy(VWMO_STUDY, { length: 20, smoothing: 3, signal: 9 })} className="rounded-md border border-slate-300 px-2 py-1 text-[10px] font-bold text-slate-700 hover:bg-slate-100">
            + VWMO
          </button>
          <button type="button" onClick={renameZlMacd} className="rounded-md border border-slate-300 px-2 py-1 text-[10px] font-bold text-slate-700 hover:bg-slate-100">
            Rename ZL MACD
          </button>
          <button type="button" onClick={() => setSrOpen((v) => !v)} className="rounded-md border border-slate-300 px-2 py-1 text-[10px] font-bold text-slate-700 hover:bg-slate-100" aria-expanded={srOpen}>
            S/R settings
          </button>
          <span className="text-[10px] font-medium text-slate-500">NEPSE · Asia/Kathmandu</span>
        </div>
      </header>

      {srOpen && (
        <div className="flex flex-wrap items-end gap-2 border-b border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px]">
          <label className="flex items-center gap-1">
            <span className="font-semibold text-slate-600">Lookback</span>
            <input type="number" min={30} max={2000} value={srDraft.lookback} onChange={(e) => setSrDraft((s) => ({ ...s, lookback: Number(e.target.value) }))} className="w-16 rounded border border-slate-300 px-1 py-0.5 tabular-nums" />
          </label>
          <label className="flex items-center gap-1">
            <span className="font-semibold text-slate-600">Pivot sensitivity</span>
            <input type="number" min={1} max={20} value={srDraft.sensitivity} onChange={(e) => setSrDraft((s) => ({ ...s, sensitivity: Number(e.target.value) }))} className="w-14 rounded border border-slate-300 px-1 py-0.5 tabular-nums" />
          </label>
          <button type="button" disabled={srBusy} onClick={() => void applySr({ lookback: srDraft.lookback, sensitivity: srDraft.sensitivity })} className="rounded bg-slate-900 px-2 py-1 font-bold text-white disabled:opacity-50">
            {srBusy ? "Drawing…" : "Apply"}
          </button>
          <button type="button" onClick={clearSr} className="rounded border border-slate-300 px-2 py-1 font-bold text-slate-700 hover:bg-white">
            Clear
          </button>
          <label className="ml-auto flex items-center gap-1 font-semibold text-slate-600">
            <input type="checkbox" checked={autoSr} onChange={toggleAutoSr} /> Auto draw
          </label>
          <span className="text-slate-500">{srCount ? `${srCount} lines` : "No auto lines"}</span>
        </div>
      )}

      {notice && <div className="border-b border-amber-200 bg-amber-50 px-3 py-1 text-[11px] text-amber-800">{notice}</div>}

      <div className="relative min-h-0 flex-1">
        <div ref={hostRef} className="absolute inset-0 [&_iframe]:!h-full [&_iframe]:!w-full" aria-label={`${CHART_NAME} — ${SECTION_NAME}`} />

        {/* Official logo watermark. It never catches the mouse, so drawing and
            dragging work through it. */}
        <div className="pointer-events-none absolute inset-0 z-10 grid select-none place-items-center" aria-hidden="true">
          <img src="/arthaved-nepse-market-logo.webp" alt="" draggable={false} className="w-[42%] max-w-[380px] opacity-[0.055]" />
        </div>

        {status === "loading" && (
          <div className="absolute inset-0 z-20 grid place-items-center bg-white">
            <div className="text-center">
              <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-slate-200 border-t-slate-700" />
              <p className="mt-3 text-xs font-medium text-slate-600">Loading {CHART_NAME}…</p>
            </div>
          </div>
        )}

        {status === "error" && (
          <div className="absolute inset-0 z-30 grid place-items-center bg-white px-4">
            <div className="max-w-md rounded-xl border border-red-200 bg-red-50 p-4 text-center">
              <p className="text-sm font-bold text-red-800">Chart could not load</p>
              <p className="mt-1 text-xs text-red-700">{error}</p>
              <p className="mt-2 text-[11px] text-red-600">
                Other dashboard pages keep working. Chart data is served by the app&apos;s own NEPSE data engine.
              </p>
              <button type="button" onClick={() => window.location.reload()} className="mt-3 rounded-lg bg-red-700 px-4 py-1.5 text-xs font-bold text-white hover:bg-red-800">
                Reload chart
              </button>
            </div>
          </div>
        )}
      </div>

      <footer className="relative z-20 flex flex-wrap items-center justify-between gap-1 border-t border-slate-200 py-1.5 pl-12 pr-3 text-[11px] text-slate-500">
        <a href="https://www.tradingview.com/" target="_blank" rel="noopener noreferrer" className="font-semibold text-slate-700 underline decoration-slate-300 underline-offset-2 hover:text-slate-900">
          Charts powered by TradingView
        </a>
        <span className="tabular-nums">
          NEPSE · {live.label}
          {live.at ? ` · last tick ${live.at} NPT` : ""}
        </span>
      </footer>
    </div>
  );
}
