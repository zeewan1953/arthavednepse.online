"use client";
import { useEffect, useMemo, useRef, useState } from "react";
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
} from "lightweight-charts";

/**
 * सफा NEPSE chart — TradingView Lightweight Charts.
 *
 * Data: हाम्रो database (stored candles) via /api/chart/udf/history.
 * सबै index र listed stock search गरेर छान्न मिल्छ। Timeframes: 5m–1M.
 * Sidebar, news, popup वा विज्ञापन छैन। Stored bars नभए "No data" मात्र।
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

type Sym = {
  symbol: string;
  description: string;
  sector?: string | null;
  kind?: string;
};

type Bar = {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number | null;
};

const UP = "#00cc44";
const DOWN = "#e60000";
const DEFAULT_SYMBOL = "NEPSE INDEX";

const RESOLUTIONS: Array<{ id: string; label: string; intraday: boolean }> = [
  { id: "5", label: "5m", intraday: true },
  { id: "15", label: "15m", intraday: true },
  { id: "30", label: "30m", intraday: true },
  { id: "60", label: "1H", intraday: true },
  { id: "1D", label: "1D", intraday: false },
  { id: "1W", label: "1W", intraday: false },
  { id: "1M", label: "1M", intraday: false },
];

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
    resolution: RESOLUTIONS.some((r) => r.id === res) ? (res as string) : "1D",
  };
}

export default function LightweightChart() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const lineRef = useRef<ISeriesApi<"Line"> | null>(null);
  const volRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const barsRef = useRef<Map<number, Bar>>(new Map());

  const init = useMemo(() => readUrl(), []);
  const [symbol, setSymbol] = useState(init.symbol);
  const [infos, setInfos] = useState<Sym[]>([]);
  const [resolution, setResolution] = useState(init.resolution);
  const [lineMode, setLineMode] = useState(false);

  const [loading, setLoading] = useState(true);
  const [empty, setEmpty] = useState(false);
  const [tick, setTick] = useState(0);

  const [pickerOpen, setPickerOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [legend, setLegend] = useState<(Bar & { prev: number | null }) | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const pickerRef = useRef<HTMLDivElement>(null);

  const isIntraday = RESOLUTIONS.find((r) => r.id === resolution)?.intraday ?? false;

  const info = useMemo(
    () => infos.find((s) => canonical(s.symbol) === symbol || s.symbol === symbol),
    [infos, symbol],
  );

  const meta = useMemo(() => {
    if (info) return info;
    const built: Sym[] = [
      { symbol: DEFAULT_SYMBOL, description: "NEPSE Index", kind: "index" },
      { symbol: "NEPSE", description: "NEPSE Index", kind: "index" },
    ];
    return built.find((s) => canonical(s.symbol) === symbol) ?? { symbol, description: "" };
  }, [info, symbol]);

  // Create chart once.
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
      grid: { vertLines: { color: "#eef1f4" }, horzLines: { color: "#eef1f4" } },
      rightPriceScale: { borderColor: "#e5e7eb", minimumWidth: 64 },
      timeScale: { borderColor: "#e5e7eb", timeVisible: false, secondsVisible: false, rightOffset: 4 },
    });
    chartRef.current = chart;

    const candle = chart.addSeries(CandlestickSeries, {
      upColor: UP,
      downColor: DOWN,
      borderUpColor: UP,
      borderDownColor: DOWN,
      wickUpColor: UP,
      wickDownColor: DOWN,
      visible: true,
    });
    const line = chart.addSeries(LineSeries, {
      color: "#2563eb",
      lineWidth: 2,
      visible: false,
      priceLineWidth: 1,
    });
    const vol = chart.addSeries(HistogramSeries, {
      priceFormat: { type: "volume" },
      priceScaleId: "volume",
      lastValueVisible: false,
      priceLineVisible: false,
    });
    vol.priceScale().applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });

    candleRef.current = candle;
    lineRef.current = line;
    volRef.current = vol;

    const handleMove = (param: MouseEventParams) => {
      if (!param.time || param.point === undefined) {
        const bars = [...barsRef.current.values()];
        const last = bars[bars.length - 1];
        const prev = bars.length > 1 ? bars[bars.length - 2].c : null;
        setLegend(last ? { ...last, prev } : null);
        return;
      }
      const t = param.time as number;
      const b = barsRef.current.get(t);
      if (!b) return;
      const bars = [...barsRef.current.values()];
      const i = bars.findIndex((x) => x.t === t);
      const prev = i > 0 ? bars[i - 1].c : null;
      setLegend({ ...b, prev });
    };
    chart.subscribeCrosshairMove(handleMove);

    return () => {
      chart.unsubscribeCrosshairMove(handleMove);
      chart.remove();
      chartRef.current = null;
      candleRef.current = null;
      lineRef.current = null;
      volRef.current = null;
    };
  }, []);

  // Load all symbols once for the picker (indices + all listed stocks).
  useEffect(() => {
    let alive = true;
    fetch("/api/chart/udf/search?all=1", { cache: "force-cache" })
      .then((r) => (r.ok ? r.json() : []))
      .then((rows: Sym[]) => {
        if (alive && Array.isArray(rows)) setInfos(rows);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  // Switch series type.
  useEffect(() => {
    candleRef.current?.applyOptions({ visible: !lineMode });
    lineRef.current?.applyOptions({ visible: lineMode });
  }, [lineMode]);

  // Keep URL in sync: ?symbol=NABIL&resolution=1D
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    p.set("symbol", symbol === DEFAULT_SYMBOL ? "NEPSE" : symbol);
    p.set("resolution", resolution);
    window.history.replaceState(null, "", `${window.location.pathname}?${p.toString()}`);
  }, [symbol, resolution]);

  // Live refresh every 60s (tab visible only).
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === "visible") setTick((n) => n + 1);
    }, 60_000);
    return () => clearInterval(id);
  }, []);

  // Load bars for the selected symbol + resolution.
  useEffect(() => {
    let alive = true;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 30_000);
    setLoading(true);
    setEmpty(false);

    (async () => {
      try {
        const now = Math.floor(Date.now() / 1000);
        const from = isIntraday ? now - 60 * 86400 : 0;
        const url = `/api/chart/udf/history?symbol=${encodeURIComponent(symbol)}&resolution=${resolution}&from=${from}&to=${now + 86400}`;
        const r = await fetch(url, { cache: "no-store", signal: ctrl.signal });
        clearTimeout(timer);
        const j = (await r.json()) as UdfResp;
        if (!alive) return;

        const candle = candleRef.current;
        const line = lineRef.current;
        const vol = volRef.current;
        const chart = chartRef.current;
        if (!candle || !line || !vol || !chart) {
          setLoading(false);
          return;
        }

        if (!r.ok || j.s !== "ok" || !j.t?.length) {
          barsRef.current = new Map();
          candle.setData([]);
          line.setData([]);
          vol.setData([]);
          setLegend(null);
          setEmpty(true);
          setLoading(false);
          return;
        }

        const bars: Bar[] = j.t.map((t, i) => ({
          t,
          o: j.o![i],
          h: j.h![i],
          l: j.l![i],
          c: j.c![i],
          v: j.no_volume ? null : (j.v?.[i] ?? null),
        }));
        barsRef.current = new Map(bars.map((b) => [b.t, b]));
        const ts = (t: number) => t as UTCTimestamp;

        candle.setData(bars.map((b) => ({ time: ts(b.t), open: b.o, high: b.h, low: b.l, close: b.c })));
        line.setData(bars.map((b) => ({ time: ts(b.t), value: b.c })));

        if (!j.no_volume) {
          vol.setData(
            bars
              .filter((b) => b.v != null && b.v > 0)
              .map((b) => ({
                time: ts(b.t),
                value: b.v as number,
                color: b.c >= b.o ? "rgba(0,204,68,0.45)" : "rgba(230,0,0,0.45)",
              })),
          );
        } else {
          vol.setData([]);
        }

        chart.timeScale().applyOptions({ timeVisible: isIntraday, secondsVisible: false });
        chart.timeScale().fitContent();

        const last = bars[bars.length - 1];
        const prev = bars.length > 1 ? bars[bars.length - 2].c : null;
        setLegend({ ...last, prev });
        setLoading(false);
      } catch {
        clearTimeout(timer);
        if (alive) {
          setLoading(false);
          setEmpty(true);
        }
      }
    })();

    return () => {
      alive = false;
      ctrl.abort();
    };
  }, [symbol, resolution, isIntraday, tick]);

  // Close symbol picker on outside click.
  useEffect(() => {
    if (!pickerOpen) return;
    const onDown = (e: PointerEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) {
        setPickerOpen(false);
      }
    };
    window.addEventListener("pointerdown", onDown);
    return () => window.removeEventListener("pointerdown", onDown);
  }, [pickerOpen]);

  const filtered = useMemo(() => {
    const q = query.trim().toUpperCase();
    if (!infos.length) return [];
    if (!q) return infos.slice(0, 200);
    const starts: Sym[] = [];
    const contains: Sym[] = [];
    for (const s of infos) {
      const sym = s.symbol.toUpperCase();
      const nm = (s.description || "").toUpperCase();
      if (sym.startsWith(q)) starts.push(s);
      else if (sym.includes(q) || nm.includes(q)) contains.push(s);
      if (starts.length >= 200) break;
    }
    return [...starts, ...contains].slice(0, 200);
  }, [infos, query]);

  const pick = (s: Sym) => {
    setSymbol(canonical(s.symbol));
    setPickerOpen(false);
    setQuery("");
    (document.activeElement as HTMLElement | null)?.blur();
  };

  const change = legend && legend.prev != null ? legend.c - legend.prev : null;
  const changePct = change != null && legend!.prev ? (change / legend!.prev) * 100 : null;
  const up = change == null || change >= 0;

  return (
    <section aria-label="NEPSE Chart" className="mb-4 overflow-hidden rounded-xl border border-border bg-surface">
      {/* Toolbar: symbol picker + timeframes + chart type */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-border px-2 py-1.5 sm:gap-2 sm:px-3">
        <div ref={pickerRef} className="relative min-w-0 flex-1 sm:max-w-[240px]">
          <input
            ref={inputRef}
            role="combobox"
            aria-expanded={pickerOpen}
            aria-label="Stock search"
            className="w-full rounded-lg border border-border bg-white px-2.5 py-1 text-xs font-bold text-foreground outline-none placeholder:font-normal placeholder:text-muted focus:border-[#00cc44]"
            placeholder="Search stock or index…"
            value={pickerOpen ? query : ticker(symbol)}
            onFocus={() => {
              setQuery("");
              setPickerOpen(true);
            }}
            onChange={(e) => {
              setQuery(e.target.value);
              if (!pickerOpen) setPickerOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && filtered[0]) pick(filtered[0]);
              if (e.key === "Escape") setPickerOpen(false);
            }}
          />
          {pickerOpen && (
            <div className="absolute left-0 top-full z-30 mt-1 max-h-72 w-[290px] max-w-[88vw] overflow-y-auto rounded-lg border border-border bg-white shadow-lg">
              {filtered.length === 0 ? (
                <div className="px-3 py-2 text-xs text-muted">
                  {infos.length === 0 ? "Loading symbols…" : "No match"}
                </div>
              ) : (
                filtered.map((s) => (
                  <button
                    key={s.symbol}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => pick(s)}
                    className={`flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-xs hover:bg-[#00cc44]/10 ${
                      canonical(s.symbol) === symbol ? "bg-[#00cc44]/10" : ""
                    }`}
                  >
                    <span className="font-bold text-foreground">{ticker(canonical(s.symbol))}</span>
                    <span className="min-w-0 flex-1 truncate text-[10px] text-muted">{s.description}</span>
                    {s.kind === "index" || s.kind === "sector_index" ? (
                      <span className="rounded bg-muted/10 px-1 text-[9px] text-muted">Index</span>
                    ) : null}
                  </button>
                ))
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-0.5 rounded-lg border border-border p-0.5">
          {RESOLUTIONS.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => setResolution(r.id)}
              className={`rounded px-1.5 py-1 text-[11px] font-bold ${
                resolution === r.id ? "bg-[#00cc44] text-white" : "text-muted hover:text-foreground"
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>

        <div className="ml-auto flex items-center gap-0.5 rounded-lg border border-border p-0.5">
          <button
            type="button"
            onClick={() => setLineMode(false)}
            className={`rounded px-1.5 py-1 text-[11px] font-bold ${
              !lineMode ? "bg-foreground text-white" : "text-muted hover:text-foreground"
            }`}
          >
            Candles
          </button>
          <button
            type="button"
            onClick={() => setLineMode(true)}
            className={`rounded px-1.5 py-1 text-[11px] font-bold ${
              lineMode ? "bg-foreground text-white" : "text-muted hover:text-foreground"
            }`}
          >
            Line
          </button>
        </div>
      </div>

      {/* Chart area */}
      <div className="relative h-[440px] w-full">
        <div ref={wrapRef} className="h-full w-full" />

        {/* OHLC legend (top-left inside chart) */}
        <div className="pointer-events-none absolute left-2 top-2 z-10 flex max-w-[calc(100%-80px)] flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] sm:text-[11px]">
          <span className="font-black text-foreground">{ticker(symbol)}</span>
          {meta.description ? <span className="truncate text-muted">{meta.description}</span> : null}
          <span className="text-muted">· {RESOLUTIONS.find((r) => r.id === resolution)?.label}</span>
          {legend && (
            <>
              <span className="text-muted">
                O <b className="text-foreground">{fmt(legend.o)}</b>
              </span>
              <span className="text-muted">
                H <b className="text-foreground">{fmt(legend.h)}</b>
              </span>
              <span className="text-muted">
                L <b className="text-foreground">{fmt(legend.l)}</b>
              </span>
              <span className="text-muted">
                C <b className="text-foreground">{fmt(legend.c)}</b>
              </span>
              {change != null && changePct != null && (
                <span className={up ? "font-bold text-[#00b33c]" : "font-bold text-[#e60000]"}>
                  {up ? "+" : ""}
                  {fmt(change)} ({up ? "+" : ""}
                  {fmt(changePct)}%)
                </span>
              )}
              {legend.v != null && (
                <span className="text-muted">
                  Vol <b className="text-foreground">{legend.v.toLocaleString("en-IN")}</b>
                </span>
              )}
            </>
          )}
        </div>

        {loading && (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center text-xs text-muted">
            चार्ट लोड हुँदैछ…
          </div>
        )}
        {!loading && empty && (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center text-xs text-muted">
            No data
          </div>
        )}

        <a
          href="https://www.tradingview.com/lightweight-charts/"
          target="_blank"
          rel="noreferrer"
          className="absolute bottom-1 right-16 z-10 text-[9px] text-muted/70 hover:underline"
        >
          TradingView Lightweight Charts™
        </a>
      </div>
    </section>
  );
}
