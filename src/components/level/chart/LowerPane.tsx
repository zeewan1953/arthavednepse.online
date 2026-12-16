"use client";

import { memo, useEffect, useRef } from "react";
import {
  createChart, LineSeries, HistogramSeries,
  type IChartApi, type ISeriesApi, type UTCTimestamp, type LogicalRange,
} from "lightweight-charts";
import {
  rsi, macd, stochastic, cci, williamsR, adx, atr, obv, mfi, cmf,
  type Bar as IndBar, type Pt,
} from "@/lib/charting/indicators";
import type { ChartSettings, IndicatorConfig } from "./types";

type AnySeries = ISeriesApi<"Line"> | ISeriesApi<"Histogram">;

/**
 * One lower indicator pane (RSI, MACD, Stochastic, …).
 * The chart is created once; data, settings and visible range update in
 * separate effects so panning/zooming never recreates the chart.
 */
function LowerPane({ cfg, bars, intraday, range, settings }: {
  cfg: IndicatorConfig;
  bars: IndBar[];
  intraday: boolean;
  range: LogicalRange | null;
  settings: ChartSettings;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<AnySeries[]>([]);
  const rafRef = useRef<number | null>(null);

  // 1) Create chart once.
  useEffect(() => {
    if (!wrapRef.current) return;
    const chart = createChart(wrapRef.current, {
      autoSize: true,
      layout: { background: { color: "#ffffff" }, textColor: "#374151", fontSize: 10, attributionLogo: false },
      grid: { vertLines: { color: "#f0f3f6" }, horzLines: { color: "#f0f3f6" } },
      rightPriceScale: { borderColor: "#e5e7eb", minimumWidth: 68 },
      timeScale: { borderColor: "#e5e7eb", timeVisible: true, secondsVisible: false, rightOffset: 6 },
      crosshair: { vertLine: { labelBackgroundColor: "#4b5563" }, horzLine: { labelBackgroundColor: "#4b5563" } },
    });
    chartRef.current = chart;
    return () => {
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
      chart.remove();
      chartRef.current = null;
      seriesRef.current = [];
    };
  }, []);

  // 2) Apply appearance settings without recreating the chart.
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.applyOptions({
      layout: { background: { color: settings.bgColor || "#ffffff" }, textColor: settings.textColor },
      grid: {
        vertLines: { color: settings.gridVisible ? settings.gridColor : "transparent", visible: settings.gridVisible },
        horzLines: { color: settings.gridVisible ? settings.gridColor : "transparent", visible: settings.gridVisible },
      },
      rightPriceScale: { borderColor: settings.borderColor, visible: settings.showRightScale },
      timeScale: { borderColor: settings.borderColor, rightOffset: settings.rightMargin, visible: settings.showTimeScale, timeVisible: intraday || true },
      crosshair: {
        vertLine: { visible: settings.crosshairMode !== "hidden", color: settings.crosshairColor },
        horzLine: { visible: settings.crosshairMode !== "hidden", color: settings.crosshairColor },
      },
    });
  }, [settings, intraday]);

  // 3) Rebuild indicator series when data or indicator settings change.
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    for (const s of seriesRef.current) { try { chart.removeSeries(s); } catch { /* already removed */ } }
    seriesRef.current = [];

    const ts = (t: number) => t as UTCTimestamp;
    const line = (pts: Pt[], color: string, width: 1 | 2 | 3) => {
      if (!pts.length) return;
      const s = chart.addSeries(LineSeries, { color, lineWidth: width, priceLineVisible: false, lastValueVisible: false });
      s.setData(pts.map((p) => ({ time: ts(p.time), value: p.value })));
      seriesRef.current.push(s);
    };
    const hist = (pts: Pt[]) => {
      if (!pts.length) return;
      const s = chart.addSeries(HistogramSeries, { priceLineVisible: false, lastValueVisible: false });
      s.setData(pts.map((p) => ({ time: ts(p.time), value: p.value, color: p.value >= 0 ? "rgba(0,204,68,0.5)" : "rgba(230,0,0,0.5)" })));
      seriesRef.current.push(s);
    };

    const p = cfg.params;
    const len = (k: string, d: number) => Math.max(1, Math.round(p[k] ?? d));

    try {
      switch (cfg.key) {
        case "rsi": line(rsi(bars, len("length", 14)), cfg.color, cfg.width); break;
        case "macd": {
          const m = macd(bars, len("fast", 12), len("slow", 26), len("signal", 9));
          hist(m.hist);
          line(m.macd, cfg.color, cfg.width);
          line(m.signal, cfg.color2 ?? "#ff9800", 1);
          break;
        }
        case "stoch": {
          const st = stochastic(bars, len("length", 14), len("smooth", 3));
          line(st.k, cfg.color, cfg.width);
          line(st.d, cfg.color2 ?? "#e60000", 1);
          break;
        }
        case "cci": line(cci(bars, len("length", 20)), cfg.color, cfg.width); break;
        case "willr": line(williamsR(bars, len("length", 14)), cfg.color, cfg.width); break;
        case "adx": {
          const a = adx(bars, len("length", 14));
          line(a.adx, cfg.color, cfg.width);
          line(a.plusDi, cfg.color2 ?? "#00b33c", 1);
          line(a.minusDi, "#e60000", 1);
          break;
        }
        case "atr": line(atr(bars, len("length", 14)), cfg.color, cfg.width); break;
        case "obv": line(obv(bars), cfg.color, cfg.width); break;
        case "mfi": line(mfi(bars, len("length", 14)), cfg.color, cfg.width); break;
        case "cmf": line(cmf(bars, len("length", 20)), cfg.color, cfg.width); break;
        default: break;
      }
    } catch { /* indicator maths failed for this data; pane stays empty */ }

    chart.timeScale().fitContent();
    if (range) {
      try { chart.timeScale().setVisibleLogicalRange(range); } catch { /* empty */ }
    }
    // range is applied here on data change; the range effect below handles later pans.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg, bars]);

  // 4) Sync visible range from the main chart (throttled with rAF).
  useEffect(() => {
    if (!range) return;
    if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      try { chartRef.current?.timeScale().setVisibleLogicalRange(range); } catch { /* empty */ }
    });
  }, [range]);

  const label = `${cfg.label}${Object.keys(cfg.params).length ? ` (${Object.values(cfg.params).join(", ")})` : ""}`;
  return (
    <div className="relative h-[130px] w-full border-t border-border">
      <div className="pointer-events-none absolute left-2 top-1 z-20 text-[10px] font-bold" style={{ color: cfg.color }}>
        {label}
      </div>
      <div ref={wrapRef} className="h-full w-full" />
    </div>
  );
}

export default memo(LowerPane);
