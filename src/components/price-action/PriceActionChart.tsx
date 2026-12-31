"use client";
import { useEffect, useRef, useState } from "react";
import {
  createChart, CandlestickSeries, LineSeries, ColorType, CrosshairMode,
  type IChartApi, type ISeriesApi, type UTCTimestamp,
} from "lightweight-charts";

const RES: Record<string, string> = { Daily: "1D", Weekly: "1W", Monthly: "1M" };

export default function PriceActionChart({ symbol, tf, height = 320, system, showFib = true, showPivot = true }: { symbol: string; tf: string; height?: number; system?: string; showFib?: boolean; showPivot?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setErr(null);
    (async () => {
      try {
        const cb = tf === "Monthly" ? 780 : tf === "Weekly" ? 260 : 200;
        const res = await fetch(`/api/price-action/bars?symbol=${encodeURIComponent(symbol)}&tf=${encodeURIComponent(tf)}&countback=${cb}`, { cache: "no-store", credentials: "include" });
        const j = await res.json();
        if (!alive) return;
        if (j.s !== "ok" || !Array.isArray(j.t)) throw new Error(j.errmsg || "No data");
        if (!ref.current) return;
        if (chartRef.current) { chartRef.current.remove(); chartRef.current = null; }
        const chart = createChart(ref.current, {
          width: ref.current.clientWidth, height,
          layout: { background: { type: ColorType.Solid, color: "#0B1020" }, textColor: "#94A3B8" },
          grid: { vertLines: { color: "#26344F" }, horzLines: { color: "#26344F" } },
          crosshair: { mode: CrosshairMode.Normal },
          rightPriceScale: { borderColor: "#26344F" },
          timeScale: { borderColor: "#26344F" },
        });
        const series = chart.addSeries(CandlestickSeries, {
          upColor: "#008000", downColor: "#FF0000",
           borderUpColor: "#008000", borderDownColor: "#FF0000",
           wickUpColor: "#008000", wickDownColor: "#FF0000",
        });
        const data = j.t.map((t: number, i: number) => ({
          time: t as UTCTimestamp, open: j.o[i], high: j.h[i], low: j.l[i], close: j.c[i],
        }));
        series.setData(data);
        // System-specific overlays
        const drawLine = (price: number, color: string, title: string) => {
          try { series.createPriceLine({ price, color, lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title }); } catch {}
        };
        // Generic swing high/low
        try {
          const highs = data.map((d:any) => d.high); const lows = data.map((d:any) => d.low);
          const lastHigh = Math.max(...highs.slice(-40));
          const lastLow = Math.min(...lows.slice(-40));
          drawLine(lastHigh, "#E9A23B", "Swing High");
          drawLine(lastLow, "#3B82F6", "Swing Low");
        } catch {}
        // System-specific fetch
        if (system) {
          try {
            const r = await fetch(`/api/price-action/${system}?symbol=${encodeURIComponent(symbol)}&tf=${encodeURIComponent(tf)}&fib=${showFib?1:0}&pivot=${showPivot?1:0}`, { cache: "no-store", credentials: "include" });
            const j = await r.json();
            if (j && j.s === "ok") {
              // zones: supports/resistances
              if (Array.isArray(j.supports)) j.supports.forEach((s:any) => { const lvl = s.level ?? s; if (typeof lvl === "number") drawLine(lvl, "#13A981", "Support"); });
              if (Array.isArray(j.resistances)) j.resistances.forEach((s:any) => { const lvl = s.level ?? s; if (typeof lvl === "number") drawLine(lvl, "#E05260", "Resistance"); });
              // structure
              if (typeof j.lastSwingHigh === "number") drawLine(j.lastSwingHigh, "#E9A23B", "Last SH");
              if (typeof j.lastSwingLow === "number") drawLine(j.lastSwingLow, "#3B82F6", "Last SL");
              if (typeof j.topSupport === "number") drawLine(j.topSupport, "#13A981", "Top Support");
              if (typeof j.topResist === "number") drawLine(j.topResist, "#E05260", "Top Resist");
              // fibonacci levels
              if (Array.isArray(j.levels)) j.levels.forEach((l:any) => { const p = typeof l === "number" ? l : (l?.price ?? l?.level); if (typeof p === "number") drawLine(p, "#A855F7", "Fib"); });
              if (j.extra && Array.isArray(j.extra.levels)) j.extra.levels.forEach((l:any) => { const p = typeof l === "number" ? l : (l?.price ?? l?.level); if (typeof p === "number") drawLine(p, "#A855F7", "Fib"); });
              // breakout
              if (typeof j.resistance20 === "number") drawLine(j.resistance20, "#E05260", "Resist20");
              if (typeof j.support20 === "number") drawLine(j.support20, "#13A981", "Support20");
              // market profile
              if (typeof j.poc === "number") drawLine(j.poc, "#F59E0B", "POC");
              if (typeof j.vah === "number") drawLine(j.vah, "#6366F1", "VAH");
              if (typeof j.val === "number") drawLine(j.val, "#6366F1", "VAL");
              // wyckoff range
              if (typeof j.rangeHigh === "number") drawLine(j.rangeHigh, "#E05260", "Range High");
              if (typeof j.rangeLow === "number") drawLine(j.rangeLow, "#13A981", "Range Low");
              // smart money FVGs
              if (Array.isArray(j.fvgs)) j.fvgs.forEach((f:any) => {
                if (typeof f.low === "number") drawLine(f.low, f.type?.includes("Bull") ? "#13A981" : "#E05260", f.type ?? "FVG");
                if (typeof f.high === "number") drawLine(f.high, f.type?.includes("Bull") ? "#13A981" : "#E05260", f.type ?? "FVG");
              });
              if (Array.isArray(j.orderBlocks)) j.orderBlocks.forEach((o:any) => {
                if (typeof o.low === "number") drawLine(o.low, o.type?.includes("Bull") ? "#3B82F6" : "#F97316", o.type ?? "OB");
                if (typeof o.high === "number") drawLine(o.high, o.type?.includes("Bull") ? "#3B82F6" : "#F97316", o.type ?? "OB");
              });
              // risk plan
              if (typeof j.stopLoss === "number") drawLine(j.stopLoss, "#E05260", "SL");
              if (typeof j.target1 === "number") drawLine(j.target1, "#13A981", "T1");
              if (typeof j.target2 === "number") drawLine(j.target2, "#13A981", "T2");
              if (typeof j.entry === "number") drawLine(j.entry, "#F59E0B", "Entry");
              // trend EMAs computed client-side
              if (system === "trend-momentum") {
                const ema = (period: number) => {
                  const k = 2/(period+1); let e = data[0].close;
                  return data.map((d:any) => { e = d.close*k + e*(1-k); return { time: d.time, value: e }; });
                };
                const e20 = chart.addSeries(LineSeries, { color: "#F59E0B", lineWidth: 1, priceLineVisible: false, lastValueVisible: false });
                e20.setData(ema(20));
                const e50 = chart.addSeries(LineSeries, { color: "#8B5CF6", lineWidth: 1, priceLineVisible: false, lastValueVisible: false });
                e50.setData(ema(50));
              }
            }
          } catch {}
        }
        chart.timeScale().fitContent();
        chartRef.current = chart;
        seriesRef.current = series;
        setLoading(false);
      } catch (x) {
        if (!alive) return;
        setErr((x as Error)?.message ?? "Failed");
        setLoading(false);
      }
    })();
    const onResize = () => {
      if (chartRef.current && ref.current) chartRef.current.applyOptions({ width: ref.current.clientWidth });
    };
    window.addEventListener("resize", onResize);
    return () => {
      alive = false;
      window.removeEventListener("resize", onResize);
      if (chartRef.current) { chartRef.current.remove(); chartRef.current = null; }
    };
  }, [symbol, tf, height, system, showFib, showPivot]);

  return (
    <div className="relative rounded-lg border border-border bg-surface overflow-hidden" style={{ height }}>
      {loading && <div className="absolute inset-0 flex items-center justify-center text-[12px] text-muted">Loading chart…</div>}
      {err && <div className="absolute inset-0 flex items-center justify-center text-[12px] text-down">{err}</div>}
      <div ref={ref} className="w-full h-full" />
    </div>
  );
}