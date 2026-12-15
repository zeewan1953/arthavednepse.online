"use client";

import { useEffect, useRef } from "react";
import {
  createChart, LineSeries, HistogramSeries,
  type IChartApi, type UTCTimestamp, type LogicalRange,
} from "lightweight-charts";
import {
  rsi, macd, stochastic, cci, williamsR, adx, atr, obv, mfi, cmf,
  type Bar as IndBar, type Pt,
} from "@/lib/charting/indicators";
import type { ChartSettings, IndicatorConfig } from "./types";

/** One lower indicator pane (RSI, MACD, Stochastic, …) synced with the main chart range. */
export default function LowerPane({
  cfg, bars, intraday, range, settings,
}: {
  cfg: IndicatorConfig;
  bars: IndBar[];
  intraday: boolean;
  range: LogicalRange | null;
  settings: ChartSettings;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!wrapRef.current) return;
    const chart = createChart(wrapRef.current, {
      autoSize: true,
      layout: { background: { color: settings.bgColor || "#ffffff" }, textColor: settings.textColor, fontSize: 10, attributionLogo: false },
      grid: { vertLines: { color: settings.gridVisible ? settings.gridColor : "transparent" }, horzLines: { color: settings.gridVisible ? settings.gridColor : "transparent" } },
      rightPriceScale: { borderColor: settings.borderColor, minimumWidth: 68, visible: settings.showRightScale },
      timeScale: { borderColor: settings.borderColor, timeVisible: true, secondsVisible: false, rightOffset: settings.rightMargin, visible: settings.showTimeScale },
      crosshair: {
        vertLine: { visible: settings.crosshairMode !== "hidden", color: settings.crosshairColor, labelBackgroundColor: "#4b5563" },
        horzLine: { visible: settings.crosshairMode !== "hidden", color: settings.crosshairColor, labelBackgroundColor: "#4b5563" },
      },
    });

    const ts = (t: number) => t as UTCTimestamp;
    const line = (pts: Pt[], color: string, width: 1 | 2 | 3) => {
      if (!pts.length) return;
      const s = chart.addSeries(LineSeries, { color, lineWidth: width, priceLineVisible: false, lastValueVisible: false });
      s.setData(pts.map((p) => ({ time: ts(p.time), value: p.value })));
    };
    const hist = (pts: Pt[]) => {
      if (!pts.length) return;
      const s = chart.addSeries(HistogramSeries, { priceLineVisible: false, lastValueVisible: false });
      s.setData(pts.map((p) => ({ time: ts(p.time), value: p.value, color: p.value >= 0 ? "rgba(0,204,68,0.5)" : "rgba(230,0,0,0.5)" })));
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

    return () => { chart.remove(); };
  }, [cfg, bars, intraday, settings, range]);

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
