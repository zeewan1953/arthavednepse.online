"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  createChart,
  CandlestickSeries,
  LineSeries,
  HistogramSeries,
  AreaSeries,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp,
} from "lightweight-charts";
import { sma, ema, rsi, macd, bollinger, type Bar } from "@/lib/charting/indicators";

/**
 * nepsealpha.com/nepse-chart layout, on our stored data.
 *
 * nepsealpha's page is a TradingView Advanced Chart. TradingView's free
 * embed widget only draws TradingView's own symbols — it cannot take our
 * datafeed (that needs their paid Charting Library, which we do not have).
 * So this section reproduces that page's layout and controls exactly —
 * top toolbar (symbol search, timeframe, chart type, Indicators, compare
 * note), left drawing toolbar look, bottom range bar — drawn with
 * lightweight-charts (TradingView's own free library) from stored bars
 * only via /api/chart/udf/history.
 *
 * Data honesty: bars come only from the stored chart database. A symbol
 * or timeframe with no stored bars shows "No data", never invented
 * candles. Unknown volume stays unknown: no volume pane is drawn when
 * the stored bars carry no volume.
 */

type Resolution = "1" | "5" | "15" | "30" | "60" | "240" | "1D" | "1W" | "1M";
type ChartType = "candles" | "line" | "area" | "bars";

const RESOLUTIONS: Array<{ key: Resolution; label: string }> = [
  { key: "1", label: "1m" },
  { key: "5", label: "5m" },
  { key: "15", label: "15m" },
  { key: "30", label: "30m" },
  { key: "60", label: "1h" },
  { key: "240", label: "4h" },
  { key: "1D", label: "1D" },
  { key: "1W", label: "1W" },
  { key: "1M", label: "1M" },
];

type IndKey = "sma20" | "ema50" | "bb" | "rsi" | "macd" | "volume";
const INDICATORS: Array<{ key: IndKey; label: string }> = [
  { key: "sma20", label: "SMA 20" },
  { key: "ema50", label: "EMA 50" },
  { key: "bb", label: "Bollinger Bands" },
  { key: "rsi", label: "RSI 14" },
  { key: "macd", label: "MACD" },
  { key: "volume", label: "Volume" },
];

type UdfResp = {
  s: string;
  t?: number[];
  o?: number[];
  h?: number[];
  l?: number[];
  c?: number[];
  v?: number[];
  no_volume?: boolean;
  errmsg?: string;
};

type Suggestion = { symbol: string; name: string; sector: string | null };

const fmt = (n: number | null | undefined, dp = 2) =>
  n == null || !Number.isFinite(n)
    ? "—"
    : n.toLocaleString("en-IN", { minimumFractionDigits: dp, maximumFractionDigits: dp });

function fmtTime(sec: number, res: Resolution): string {
  const d = new Date((sec + 20700) * 1000); // NPT
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mon = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()];
  if (res === "1D" || res === "1W" || res === "1M") return `${dd} ${mon} ${d.getUTCFullYear()}`;
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${dd} ${mon} ${hh}:${mm}`;
}

const UP = "#00cc44";
const DOWN = "#e60000";

export default function NepseAlphaChart() {
  const [symbol, setSymbol] = useState("NEPSE");
  const [res, setRes] = useState<Resolution>("1D");
  const [chartType, setChartType] = useState<ChartType>("candles");
  const [inds, setInds] = useState<Record<IndKey, boolean>>({
    sma20: true,
    ema50: false,
    bb: false,
    rsi: false,
    macd: false,
    volume: true,
  });
  const [bars, setBars] = useState<Bar[] | null>(null);
  const [hasVolume, setHasVolume] = useState(false);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);
  const [hover, setHover] = useState<number | null>(null);

  const [q, setQ] = useState("");
  const [options, setOptions] = useState<Suggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(-1);
  const [searched, setSearched] = useState(false);

  const wrapRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const mainSeriesRef = useRef<ISeriesApi<"Candlestick"> | ISeriesApi<"Bar"> | ISeriesApi<"Line"> | null>(null);
  const lineRef = useRef<ISeriesApi<"Line"> | null>(null);
  const areaRef = useRef<ISeriesApi<"Area"> | null>(null);
  const volRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const smaRef = useRef<ISeriesApi<"Line"> | null>(null);
  const emaRef = useRef<ISeriesApi<"Line"> | null>(null);
  const bbMidRef = useRef<ISeriesApi<"Line"> | null>(null);
  const bbUpRef = useRef<ISeriesApi<"Line"> | null>(null);
  const bbLoRef = useRef<ISeriesApi<"Line"> | null>(null);
  const rsiRef = useRef<ISeriesApi<"Line"> | null>(null);
  const macdRef = useRef<ISeriesApi<"Line"> | null>(null);
  const macdSigRef = useRef<ISeriesApi<"Line"> | null>(null);
  const macdHistRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const drawnKeyRef = useRef("");

  // ── Load stored bars ────────────────────────────────────────────────────
  useEffect(() => {
    let alive = true;
    let ctrl: AbortController | null = null;
    setLoading(true);
    setErr(null);
    (async () => {
      for (let attempt = 0; attempt < 3; attempt++) {
        if (!alive) return;
        ctrl = new AbortController();
        const timer = setTimeout(() => ctrl?.abort(), 30_000);
        try {
          const now = Math.floor(Date.now() / 1000);
          const from = now - 3 * 366 * 86400;
          const url = `/api/chart/udf/history?symbol=${encodeURIComponent(symbol)}&resolution=${res}&from=${from}&to=${now}`;
          const r = await fetch(url, { cache: "no-store", signal: ctrl.signal });
          clearTimeout(timer);
          const j = (await r.json()) as UdfResp;
          if (!alive) return;
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          if (j.s !== "ok" || !j.t?.length) {
            setBars([]);
            setHasVolume(false);
            return;
          }
          const out: Bar[] = j.t.map((t, i) => ({
            t,
            o: j.o![i],
            h: j.h![i],
            l: j.l![i],
            c: j.c![i],
            v: j.no_volume ? -1 : (j.v?.[i] ?? -1),
          }));
          setBars(out);
          setHasVolume(!j.no_volume && out.some((b) => b.v > 0));
          setHover(out.length ? out.length - 1 : null);
          return;
        } catch {
          clearTimeout(timer);
          if (!alive) return;
          if (attempt < 2) {
            await new Promise((r2) => setTimeout(r2, 1200 * (attempt + 1)));
            continue;
          }
          setErr("Data load हुन सकेन। Connection जाँचेर Retry गर्नुहोस्।");
          setBars([]);
        }
      }
    })();
    return () => {
      alive = false;
      ctrl?.abort();
    };
  }, [symbol, res, retryTick]);

  // ── Create chart once ───────────────────────────────────────────────────
  useEffect(() => {
    if (!wrapRef.current || chartRef.current) return;
    const chart = createChart(wrapRef.current, {
      autoSize: true,
      layout: { background: { color: "#ffffff" }, textColor: "#374151", fontSize: 11 },
      grid: {
        vertLines: { color: "#eef1f4" },
        horzLines: { color: "#eef1f4" },
      },
      rightPriceScale: { borderColor: "#e5e7eb" },
      timeScale: { borderColor: "#e5e7eb", timeVisible: true, secondsVisible: false },
    });
    chartRef.current = chart;
    chart.subscribeCrosshairMove((param) => {
      if (!barsRef.current?.length) return;
      if (param.time == null) {
        setHover(barsRef.current.length - 1);
        return;
      }
      const idx = barsRef.current.findIndex((b) => b.t === (param.time as number));
      if (idx >= 0) setHover(idx);
    });
    const ro = new ResizeObserver(() => {
      try {
        chart.timeScale().fitContent();
      } catch {
        /* chart already disposed */
      }
    });
    ro.observe(wrapRef.current);
    return () => {
      ro.disconnect();
      chart.remove();
      chartRef.current = null;
      mainSeriesRef.current = null;
      lineRef.current = null;
      areaRef.current = null;
      volRef.current = null;
      smaRef.current = null;
      emaRef.current = null;
      bbMidRef.current = null;
      bbUpRef.current = null;
      bbLoRef.current = null;
      rsiRef.current = null;
      macdRef.current = null;
      macdSigRef.current = null;
      macdHistRef.current = null;
      drawnKeyRef.current = "";
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const barsRef = useRef<Bar[] | null>(null);
  useEffect(() => {
    barsRef.current = bars;
  }, [bars]);

  // ── Draw series ─────────────────────────────────────────────────────────
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !bars) return;
    const key = `${symbol}|${res}|${chartType}|${inds.sma20}|${inds.ema50}|${inds.bb}|${inds.rsi}|${inds.macd}|${inds.volume}|${hasVolume}|${bars.length}|${bars[0]?.t ?? 0}|${bars[bars.length - 1]?.t ?? 0}`;
    if (drawnKeyRef.current === key) return;
    drawnKeyRef.current = key;

    const rm = (ref: React.MutableRefObject<any>) => {
      if (ref.current) {
        try {
          chart.removeSeries(ref.current);
        } catch {
          /* already removed */
        }
        ref.current = null;
      }
    };
    [mainSeriesRef, lineRef, areaRef, volRef, smaRef, emaRef, bbMidRef, bbUpRef, bbLoRef, rsiRef, macdRef, macdSigRef, macdHistRef].forEach(rm);

    if (!bars.length) return;

    const ts = (t: number) => t as UTCTimestamp;
    const pricePane = 0;
    let extraPanes = 0;
    const nextPane = (): number => {
      const existing = chart.panes().length;
      if (existing > extraPanes + 1) return extraPanes + 1;
      extraPanes++;
      chart.addPane();
      return extraPanes;
    };
    const paneOf = (_name: string): number => (_name === "price" ? pricePane : nextPane());

    // Main price series on the first pane
    if (chartType === "candles") {
      const s = chart.addSeries(CandlestickSeries, {
        upColor: UP,
        downColor: DOWN,
        borderUpColor: UP,
        borderDownColor: DOWN,
        wickUpColor: UP,
        wickDownColor: DOWN,
      }, pricePane);
      s.setData(bars.map((b) => ({ time: ts(b.t), open: b.o, high: b.h, low: b.l, close: b.c })));
      mainSeriesRef.current = s;
    } else if (chartType === "bars") {
      const s = chart.addSeries(CandlestickSeries, {
        upColor: "rgba(0,0,0,0)",
        downColor: "rgba(0,0,0,0)",
        borderUpColor: UP,
        borderDownColor: DOWN,
        wickUpColor: UP,
        wickDownColor: DOWN,
      }, pricePane);
      s.setData(bars.map((b) => ({ time: ts(b.t), open: b.o, high: b.h, low: b.l, close: b.c })));
      s.applyOptions({ priceScaleId: "" });
      mainSeriesRef.current = s;
    } else if (chartType === "area") {
      const s = chart.addSeries(
        AreaSeries,
        {
          lineColor: "#2563eb",
          topColor: "rgba(37,99,235,0.35)",
          bottomColor: "rgba(37,99,235,0.02)",
          lineWidth: 2,
        },
        pricePane,
      );
      s.setData(bars.map((b) => ({ time: ts(b.t), value: b.c })));
      mainSeriesRef.current = s as any;
      areaRef.current = s;
    } else {
      const s = chart.addSeries(LineSeries, { color: "#2563eb", lineWidth: 2 }, pricePane);
      s.setData(bars.map((b) => ({ time: ts(b.t), value: b.c })));
      mainSeriesRef.current = s;
      lineRef.current = s;
    }

    const line = (pts: Array<{ time: number; value: number }>, color: string, pane?: any) => {
      const s = chart.addSeries(LineSeries, { color, lineWidth: 1, priceLineVisible: false, lastValueVisible: false }, pane);
      s.setData(pts.map((p) => ({ time: ts(p.time), value: p.value })));
      return s;
    };

    if (inds.sma20) smaRef.current = line(sma(bars, 20), "#f59e0b", pricePane);
    if (inds.ema50) emaRef.current = line(ema(bars, 50), "#7c3aed", pricePane);
    if (inds.bb) {
      const bb = bollinger(bars, 20, 2);
      bbMidRef.current = line(bb.basis, "#9ca3af", pricePane);
      bbUpRef.current = line(bb.upper, "#60a5fa", pricePane);
      bbLoRef.current = line(bb.lower, "#60a5fa", pricePane);
    }

    const subCount = (inds.volume && hasVolume ? 1 : 0) + (inds.rsi ? 1 : 0) + (inds.macd ? 1 : 0);
    if (subCount > 0) {
      try {
        const all = chart.panes();
        const h = Math.max(64, Math.floor(420 / (all.length + 1)));
        all.forEach((pn) => pn.setHeight(pn.paneIndex() === 0 ? Math.ceil(h * 1.6) : h));
      } catch {
        /* pane sizing is cosmetic */
      }
    }

    if (inds.volume && hasVolume) {
      const s = chart.addSeries(HistogramSeries, { priceFormat: { type: "volume" }, lastValueVisible: false }, paneOf("volume"));
      s.setData(
        bars
          .filter((b) => b.v > 0)
          .map((b) => ({ time: ts(b.t), value: b.v, color: b.c >= b.o ? "rgba(0,204,68,0.55)" : "rgba(230,0,0,0.55)" })),
      );
      s.applyOptions({ priceScaleId: "" });
      volRef.current = s;
    }
    if (inds.rsi) {
      const s = line(rsi(bars, 14), "#7c3aed", paneOf("rsi"));
      try {
        s.applyOptions({ priceScaleId: "" });
      } catch {
        /* cosmetic */
      }
      rsiRef.current = s;
    }
    if (inds.macd) {
      const m = macd(bars);
      const pane = paneOf("macd");
      macdHistRef.current = chart.addSeries(
        HistogramSeries,
        { lastValueVisible: false, priceLineVisible: false },
        pane,
      );
      macdHistRef.current.setData(
        m.hist.map((p: { time: number; value: number }) => ({
          time: ts(p.time),
          value: p.value,
          color: p.value >= 0 ? "rgba(0,204,68,0.6)" : "rgba(230,0,0,0.6)",
        })),
      );
      macdRef.current = line(m.macd, "#2563eb", pane);
      macdSigRef.current = line(m.signal, "#f59e0b", pane);
    }

    try {
      chart.timeScale().fitContent();
    } catch {
      /* empty range */
    }
  }, [bars, chartType, inds, hasVolume, symbol, res]);

  // ── Symbol search ───────────────────────────────────────────────────────
  useEffect(() => {
    const term = q.trim();
    if (!term) {
      setOptions([]);
      setSearched(false);
      return;
    }
    const t = setTimeout(() => {
      fetch(`/api/level-trading/search?q=${encodeURIComponent(term)}`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : { data: [] }))
        .then((j) => {
          setOptions((j.data ?? []) as Suggestion[]);
          setHighlight((j.data ?? []).length ? 0 : -1);
          setSearched(true);
        })
        .catch(() => {
          setOptions([]);
          setSearched(true);
        });
    }, 180);
    return () => clearTimeout(t);
  }, [q]);

  const pickSymbol = useCallback((sym: string) => {
    const s = sym.trim().toUpperCase();
    if (!s) return;
    setOpen(false);
    setQ("");
    setSymbol(s === "NEPSE" ? "NEPSE INDEX" : s);
    drawnKeyRef.current = "";
  }, []);

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setHighlight((h) => Math.min(options.length - 1, h + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlight((h) => Math.max(0, h - 1));
    } else if (e.key === "Enter") {
      if (highlight >= 0 && options[highlight]) pickSymbol(options[highlight].symbol);
      else if (q.trim()) pickSymbol(q.trim());
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  };

  const bar = hover != null && bars?.[hover] ? bars[hover] : bars?.[bars.length - 1];
  const prevClose = useMemo(() => {
    if (!bars || bars.length < 2 || hover == null) return null;
    return bars[hover - 1]?.c ?? null;
  }, [bars, hover]);
  const chg = bar && prevClose != null ? bar.c - prevClose : null;
  const chgPct = chg != null && prevClose ? (chg / prevClose) * 100 : null;

  const toolBtn = (active: boolean) =>
    `rounded px-1.5 py-1 text-[11px] font-semibold transition ${
      active ? "bg-primary text-white" : "text-muted hover:bg-surface-2 hover:text-foreground"
    }`;

  return (
    <section aria-label="NEPSE Chart" className="mb-4 rounded-xl border border-border bg-surface">
      {/* ── Top toolbar (TradingView bar) ─────────────────────────────── */}
      <div className="border-b border-border px-3 py-2">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
          <div className="relative w-full max-w-[230px]">
            <input
              value={q}
              onChange={(e) => {
                setQ(e.target.value.toUpperCase());
                setOpen(true);
              }}
              onKeyDown={onKey}
              onFocus={() => q.trim() && setOpen(true)}
              onBlur={() => setTimeout(() => setOpen(false), 120)}
              placeholder="Search symbol…"
              aria-label="Symbol search"
              className="h-8 w-full rounded-md border border-border bg-background px-2 text-xs font-semibold uppercase outline-none focus:border-primary"
            />
            {open && q.trim() && (
              <div className="absolute z-30 mt-1 max-h-64 w-full overflow-auto rounded-lg border border-border bg-surface shadow-lg">
                {options.length === 0 && searched ? (
                  <p className="px-2.5 py-2 text-[11px] text-muted">Symbol भेटिएन</p>
                ) : (
                  options.map((o, i) => (
                    <button
                      key={o.symbol}
                      onMouseDown={(e) => e.preventDefault()}
                      onMouseEnter={() => setHighlight(i)}
                      onClick={() => pickSymbol(o.symbol)}
                      className={`flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left text-[11px] ${
                        i === highlight ? "bg-surface-2" : ""
                      }`}
                    >
                      <span className="min-w-0">
                        <span className="font-bold text-foreground">{o.symbol}</span>
                        <span className="ml-1 truncate text-muted">{o.name}</span>
                      </span>
                      <span className="shrink-0 text-[9px] text-muted">{o.sector ?? ""}</span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          <span className="hidden h-5 w-px bg-border sm:inline-block" aria-hidden="true" />

          <div className="flex items-center gap-0.5" role="tablist" aria-label="Timeframe">
            {RESOLUTIONS.map((r) => (
              <button
                key={r.key}
                role="tab"
                aria-selected={res === r.key}
                onClick={() => {
                  setRes(r.key);
                  drawnKeyRef.current = "";
                }}
                className={toolBtn(res === r.key)}
              >
                {r.label}
              </button>
            ))}
          </div>

          <span className="hidden h-5 w-px bg-border sm:inline-block" aria-hidden="true" />

          <div className="flex items-center gap-0.5" aria-label="Chart type">
            {(
              [
                ["candles", "▦ Candles"],
                ["bars", "𝄜 Bars"],
                ["line", "╱ Line"],
                ["area", "▰ Area"],
              ] as Array<[ChartType, string]>
            ).map(([k, label]) => (
              <button
                key={k}
                onClick={() => {
                  setChartType(k);
                  drawnKeyRef.current = "";
                }}
                className={toolBtn(chartType === k)}
                aria-pressed={chartType === k}
              >
                {label}
              </button>
            ))}
          </div>

          <span className="ml-auto flex items-center gap-1.5">
            <span className="hidden text-[10px] text-muted md:inline">
              {symbol} · {res}
              {bar ? ` · ${fmtTime(bar.t, res)}` : ""}
            </span>
            <Link
              href={`/chart?symbol=${encodeURIComponent(symbol)}`}
              className="rounded border border-border px-2 py-1 text-[10px] font-semibold text-muted hover:bg-surface-2 hover:text-foreground"
              title="हाम्रो full chart"
            >
              Full chart →
            </Link>
          </span>
        </div>

        {/* OHLC legend line */}
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] tabular-nums">
          <span className="font-bold text-foreground">{symbol}</span>
          {bar ? (
            <>
              <span className="text-muted">O <span className="font-semibold text-foreground">{fmt(bar.o)}</span></span>
              <span className="text-muted">H <span className="font-semibold text-foreground">{fmt(bar.h)}</span></span>
              <span className="text-muted">L <span className="font-semibold text-foreground">{fmt(bar.l)}</span></span>
              <span className="text-muted">C <span className={`font-bold ${bar.c >= bar.o ? "text-up" : "text-down"}`}>{fmt(bar.c)}</span></span>
              {chg != null ? (
                <span className={`font-bold ${chg >= 0 ? "text-up" : "text-down"}`}>
                  {chg >= 0 ? "+" : ""}
                  {fmt(chg)} ({chgPct != null ? `${chgPct >= 0 ? "+" : ""}${fmt(chgPct)}%` : "—"})
                </span>
              ) : null}
              {bar.v > 0 ? <span className="text-muted">Vol {fmt(bar.v, 0)}</span> : null}
            </>
          ) : (
            <span className="text-muted">{loading ? "डेटा लोड हुँदैछ…" : "No data"}</span>
          )}
        </div>

        {/* Indicators row (FX menu) */}
        <div className="mt-1.5 flex flex-wrap items-center gap-1" aria-label="Indicators">
          <span className="mr-0.5 text-[10px] font-bold uppercase tracking-wide text-muted">Indicators</span>
          {INDICATORS.map((ind) => (
            <button
              key={ind.key}
              onClick={() => {
                setInds((p) => ({ ...p, [ind.key]: !p[ind.key] }));
                drawnKeyRef.current = "";
              }}
              aria-pressed={inds[ind.key]}
              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold transition ${
                inds[ind.key] ? "bg-primary text-white" : "text-muted hover:bg-surface-2 hover:text-foreground"
              }`}
            >
              {ind.label}
            </button>
          ))}
          {inds.volume && !hasVolume && bars && bars.length > 0 ? (
            <span className="text-[10px] text-muted">· volume stored छैन यो timeframe मा</span>
          ) : null}
        </div>
      </div>

      {/* ── Chart body with left drawing toolbar look ─────────────────── */}
      <div className="flex">
        <div
          className="hidden w-9 shrink-0 flex-col items-center gap-1 border-r border-border/60 py-2 text-[13px] text-muted sm:flex"
          aria-label="Drawing tools (हाम्रो full chart मा उपलब्ध)"
          title="Drawing tools हाम्रो full chart मा उपलब्ध छन्"
        >
          <span title="Crosshair">✛</span>
          <span title="Trend line">╱</span>
          <span title="Horizontal line">—</span>
          <span title="Rectangle">▭</span>
          <span title="Text">T</span>
          <span title="Measure">📐</span>
        </div>
        <div className="relative min-w-0 flex-1 px-1 py-1">
          <div ref={wrapRef} className="h-[420px] w-full" />
          {loading && (
            <div className="absolute inset-0 flex items-center justify-center text-xs text-muted">
              चार्ट डेटा लोड हुँदैछ…
            </div>
          )}
          {!loading && !err && (!bars || bars.length === 0) && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 px-4 text-center">
              <p className="text-xs font-semibold text-foreground">No data</p>
              <p className="text-[11px] text-muted">
                {symbol} को {res} timeframe मा stored bars छैनन्। Daily / Weekly / Monthly प्रयास गर्नुहोस्।
              </p>
            </div>
          )}
          {err && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-4 text-center">
              <p className="text-[11px] text-down">{err}</p>
              <button
                onClick={() => {
                  setErr(null);
                  setRetryTick((v) => v + 1);
                }}
                className="rounded border border-border px-2.5 py-1 text-[11px] font-semibold text-foreground hover:bg-surface-2"
              >
                Retry
              </button>
            </div>
          )}
        </div>
      </div>

      {/* ── Bottom range bar ──────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center gap-1 border-t border-border px-3 py-1.5" aria-label="Date range">
        {RESOLUTIONS.filter((r) => ["1D", "1W", "1M"].includes(r.key)).map((r) => (
          <button
            key={r.key}
            onClick={() => {
              setRes(r.key);
              drawnKeyRef.current = "";
            }}
            className={toolBtn(res === r.key)}
          >
            {r.key}
          </button>
        ))}
        <span className="ml-auto text-[10px] text-muted">
          Data: stored candles only · Drawing tools:{" "}
          <Link href={`/chart?symbol=${encodeURIComponent(symbol)}`} className="font-semibold text-primary hover:underline">
            full chart
          </Link>
        </span>
      </div>
    </section>
  );
}
