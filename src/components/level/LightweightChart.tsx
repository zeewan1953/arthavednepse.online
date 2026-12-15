"use client";
import { useEffect, useRef, useState } from "react";
import {
  createChart,
  CandlestickSeries,
  HistogramSeries,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp,
} from "lightweight-charts";

/**
 * आधारभूत NEPSE chart — TradingView Lightweight Charts library.
 *
 * Data: हाम्रो database (stored candles) via /api/chart/udf/history.
 * Default: NEPSE index, 1D. Stored bars नभएमा "No data" देखाउँछ,
 * invented candle बनाइँदैन। Popup/विज्ञापन छैन।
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

const UP = "#00cc44";
const DOWN = "#e60000";

export default function LightweightChart() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const volRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const [loading, setLoading] = useState(true);
  const [empty, setEmpty] = useState(false);

  useEffect(() => {
    if (!wrapRef.current) return;
    const chart = createChart(wrapRef.current, {
      autoSize: true,
      layout: { background: { color: "#ffffff" }, textColor: "#374151", fontSize: 11 },
      grid: { vertLines: { color: "#eef1f4" }, horzLines: { color: "#eef1f4" } },
      rightPriceScale: { borderColor: "#e5e7eb" },
      timeScale: { borderColor: "#e5e7eb", timeVisible: true, secondsVisible: false },
    });
    chartRef.current = chart;
    return () => {
      chart.remove();
      chartRef.current = null;
      candleRef.current = null;
      volRef.current = null;
    };
  }, []);

  useEffect(() => {
    let alive = true;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 30_000);
    setLoading(true);
    setEmpty(false);

    (async () => {
      try {
        const now = Math.floor(Date.now() / 1000);
        const url = `/api/chart/udf/history?symbol=NEPSE&resolution=1D&from=${now - 5 * 366 * 86400}&to=${now}`;
        const r = await fetch(url, { cache: "no-store", signal: ctrl.signal });
        clearTimeout(timer);
        const j = (await r.json()) as UdfResp;
        if (!alive) return;
        if (!r.ok || j.s !== "ok" || !j.t?.length) {
          setEmpty(true);
          setLoading(false);
          return;
        }
        const chart = chartRef.current;
        if (!chart) return;

        if (!candleRef.current) {
          const s = chart.addSeries(CandlestickSeries, {
            upColor: UP,
            downColor: DOWN,
            borderUpColor: UP,
            borderDownColor: DOWN,
            wickUpColor: UP,
            wickDownColor: DOWN,
          });
          candleRef.current = s;
        }
        if (!volRef.current) {
          const v = chart.addSeries(HistogramSeries, {
            priceFormat: { type: "volume" },
            priceScaleId: "volume",
            lastValueVisible: false,
            priceLineVisible: false,
          });
          v.priceScale().applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
          volRef.current = v;
        }

        const ts = (t: number) => t as UTCTimestamp;
        candleRef.current.setData(
          j.t.map((t, i) => ({
            time: ts(t),
            open: j.o![i],
            high: j.h![i],
            low: j.l![i],
            close: j.c![i],
          })),
        );
        if (!j.no_volume) {
          volRef.current.setData(
            j.t
              .map((t, i) => ({ t, v: j.v?.[i] ?? 0, c: j.c![i], o: j.o![i] }))
              .filter((b) => b.v > 0)
              .map((b) => ({
                time: ts(b.t),
                value: b.v,
                color: b.c >= b.o ? "rgba(0,204,68,0.5)" : "rgba(230,0,0,0.5)",
              })),
          );
        } else {
          volRef.current.setData([]);
        }
        chart.timeScale().fitContent();
        setLoading(false);
      } catch {
        clearTimeout(timer);
        if (alive) {
          setEmpty(true);
          setLoading(false);
        }
      }
    })();

    return () => {
      alive = false;
      ctrl.abort();
    };
  }, []);

  return (
    <section aria-label="NEPSE Chart" className="mb-4 rounded-xl border border-border bg-surface p-2">
      <div className="relative h-[420px] w-full">
        <div ref={wrapRef} className="h-full w-full" />
        {loading && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-muted">
            चार्ट लोड हुँदैछ…
          </div>
        )}
        {!loading && empty && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-muted">
            No data
          </div>
        )}
      </div>
    </section>
  );
}
