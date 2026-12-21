"use client";

import { memo, useEffect, useRef, useState } from "react";
import {
  createChart, LineSeries, HistogramSeries,
  type IChartApi, type ISeriesApi, type UTCTimestamp, type LogicalRange, type Time,
} from "lightweight-charts";
import {
  rsi, macd, stochastic, cci, williamsR, adx, atr, obv, mfi, cmf,
  type Bar as IndBar, type Pt,
} from "@/lib/charting/indicators";
import { nepseTickMark, nepseTimeLabel } from "@/lib/charting/time-format";
import * as Indicators from "@/lib/charting/indicators";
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
  const [status, setStatus] = useState("");

  // 1) Create chart once.
  useEffect(() => {
    if (!wrapRef.current) return;
    const chart = createChart(wrapRef.current, {
      autoSize: true,
      localization: { timeFormatter: (time: Time) => nepseTimeLabel(time, true) },
      layout: { background: { color: "#131722" }, textColor: "#d1d4dc", fontSize: 10, attributionLogo: false },
      grid: { vertLines: { color: "#242836" }, horzLines: { color: "#242836" } },
      rightPriceScale: { borderColor: "#2a2e39", minimumWidth: 68 },
      timeScale: { tickMarkFormatter: nepseTickMark, borderColor: "#2a2e39", timeVisible: true, secondsVisible: false, rightOffset: 6 },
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
      localization: { timeFormatter: (time: Time) => nepseTimeLabel(time, intraday) },
      layout: { background: { color: settings.bgColor || "#0a142c" }, textColor: settings.textColor },
      grid: {
        vertLines: { color: settings.gridVisible ? settings.gridColor : "transparent", visible: settings.gridVisible },
        horzLines: { color: settings.gridVisible ? settings.gridColor : "transparent", visible: settings.gridVisible },
      },
      rightPriceScale: { borderColor: settings.borderColor, visible: settings.showRightScale },
      timeScale: { borderColor: settings.borderColor, rightOffset: settings.rightMargin, visible: settings.showTimeScale, timeVisible: intraday },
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
    let rendered = 0;

    const ts = (t: number) => t as UTCTimestamp;
    const line = (pts: Pt[], color: string, width: 1 | 2 | 3) => {
      const values = new Map(pts.filter(p => Number.isFinite(p.value)).map(p => [p.time, p.value]));
      if (!values.size) return;
      const s = chart.addSeries(LineSeries, { color, lineWidth: width, priceLineVisible: false, lastValueVisible: false });
      // Keep warm-up bars on the same logical timeline as the price chart.
      s.setData(bars.map(b => { const v = values.get(b.t); return v == null ? {time: ts(b.t)} : {time: ts(b.t), value: v}; }));
      seriesRef.current.push(s);
      rendered++;
    };
    const hist = (pts: Pt[]) => {
      const values = new Map(pts.filter(p => Number.isFinite(p.value)).map(p => [p.time, p.value]));
      if (!values.size) return;
      const s = chart.addSeries(HistogramSeries, { priceLineVisible: false, lastValueVisible: false });
      s.setData(bars.map(b => { const v = values.get(b.t); return v == null ? {time: ts(b.t)} :
        {time: ts(b.t), value: v, color: v >= 0 ? "rgba(34,197,94,0.55)" : "rgba(239,83,80,0.55)"}; }));
      seriesRef.current.push(s);
      rendered++;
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
          line(st.d, cfg.color2 ?? "#ef5350", 1);
          break;
        }
        case "cci": line(cci(bars, len("length", 20)), cfg.color, cfg.width); break;
        case "willr": line(williamsR(bars, len("length", 14)), cfg.color, cfg.width); break;
        case "adx": {
          const a = adx(bars, len("length", 14));
          line(a.adx, cfg.color, cfg.width);
          line(a.plusDi, cfg.color2 ?? "#22c55e", 1);
          line(a.minusDi, "#ef5350", 1);
          break;
        }
        case "roc": line(Indicators.roc(bars, len("length", 12)), cfg.color, cfg.width); break;
        case "ao": line(Indicators.awesomeOscillator(bars), cfg.color, cfg.width); break;
        case "trix": line(Indicators.trix(bars, len("length", 15)), cfg.color, cfg.width); break;
        case "ppo": line(Indicators.ppo(bars), cfg.color, cfg.width); break;
        case "ppohist": hist(Indicators.ppoHist(bars)); break;
        case "dpo": line(Indicators.dpo(bars, len("length", 20)), cfg.color, cfg.width); break;
        case "elder": {
          const e = Indicators.elderRay(bars, len("length", 13));
          line(e.bull, cfg.color, cfg.width); line(e.bear, cfg.color2 ?? "#ef5350", 1); break;
        }
        case "nvi": line(Indicators.nvi(bars), cfg.color, cfg.width); break;
        case "bbwidth":
        case "bbpercent": {
          const b = Indicators.bollingerStudies(bars, len("length", 20), p.mult ?? 2);
          line(cfg.key === "bbwidth" ? b.width : b.percentB, cfg.color, cfg.width); break;
        }
        case "dcwidth": line(Indicators.donchianWidth(bars, len("length", 20)), cfg.color, cfg.width); break;
        case "chaikin": line(Indicators.chaikinOscillator(bars), cfg.color, cfg.width); break;
        case "rvol": line(Indicators.rvol(bars, len("length", 20)), cfg.color, cfg.width); break;
        case "zscore": line(Indicators.zScore(bars, len("length", 20)), cfg.color, cfg.width); break;
        case "regr2": line(Indicators.linRegR2(bars, len("length", 20)), cfg.color, cfg.width); break;
        case "aroon": {
          const a = Indicators.aroon(bars, len("length", 14));
          line(a.up, cfg.color, cfg.width); line(a.down, cfg.color2 ?? "#ef5350", 1); break;
        }
        case "uo": line(Indicators.ultimateOscillator(bars), cfg.color, cfg.width); break;
        case "stochrsi": line(Indicators.stochRsi(bars), cfg.color, cfg.width); break;
        case "cmo": line(Indicators.cmo(bars, len("length", 14)), cfg.color, cfg.width); break;
        case "tsi": line(Indicators.tsi(bars), cfg.color, cfg.width); break;
        case "momentum": line(Indicators.momentum(bars, len("length", 12)), cfg.color, cfg.width); break;
        case "vortex": {
          const v = Indicators.vortex(bars, len("length", 14));
          line(v.plus, cfg.color, cfg.width); line(v.minus, cfg.color2 ?? "#ef5350", 1); break;
        }
        case "adl": line(Indicators.accumulationDistribution(bars), cfg.color, cfg.width); break;
        case "force": line(Indicators.forceIndex(bars, len("length", 13)), cfg.color, cfg.width); break;
        case "volosc": line(Indicators.volumeOscillator(bars), cfg.color, cfg.width); break;
        case "stdev": line(Indicators.stdev(bars, len("length", 20)), cfg.color, cfg.width); break;
        case "histvol": line(Indicators.historicalVolatility(bars, len("length", 20)), cfg.color, cfg.width); break;
        case "atr": line(atr(bars, len("length", 14)), cfg.color, cfg.width); break;
        case "obv": line(obv(bars), cfg.color, cfg.width); break;
        case "mfi": line(mfi(bars, len("length", 14)), cfg.color, cfg.width); break;
        case "cmf": line(cmf(bars, len("length", 20)), cfg.color, cfg.width); break;
        case "bop": line(Indicators.balanceOfPower(bars), cfg.color, cfg.width); break;
        case "pvt": line(Indicators.priceVolumeTrend(bars), cfg.color, cfg.width); break;
        default: break;
      }
      setStatus(rendered ? "" : "Insufficient or unavailable data for this indicator.");
    } catch { setStatus("This indicator could not be displayed for the loaded data."); }

    // Apply the shared range once. Calling fitContent() first doubles the
    // layout work on every data change and makes the pane feel slow.
    if (range) {
      try { chart.timeScale().setVisibleLogicalRange(range); } catch { chart.timeScale().fitContent(); }
    } else {
      chart.timeScale().fitContent();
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
      {status && <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-[11px] text-muted">{status}</div>}
      <div ref={wrapRef} className="h-full w-full" />
    </div>
  );
}

export default memo(LowerPane);

