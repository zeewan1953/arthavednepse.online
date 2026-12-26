"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Plain canvas candle chart for the Advanced Chart page.
 *
 * It is used when the TradingView library cannot start (for example a browser
 * that blocks the library's `blob:` iframe). The data is the same: every bar
 * comes from `/api/chart/udf/history`, which reads the chart database.
 *
 * The first request is small (latest 150 bars) so candles appear fast. The
 * complete stored history is then loaded in the background and stays
 * reachable with wheel zoom and horizontal drag.
 */

type Bar = { t: number; o: number; h: number; l: number; c: number; v: number };

type Props = {
  symbol: string;
  interval: string;
  onIntervalChange: (interval: string) => void;
};

const INTERVALS = ["1", "5", "15", "60", "1D", "1W", "1M"];
const INITIAL_BARS = 150;
const MIN_BARS = 30;
const LABEL: Record<string, string> = {
  "1": "1m",
  "5": "5m",
  "15": "15m",
  "60": "1h",
  "1D": "1D",
  "1W": "1W",
  "1M": "1M",
};

const NPT_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kathmandu" });
const NPT_TIME = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kathmandu", hour: "2-digit", minute: "2-digit" });

function dayLabel(sec: number, longRange: boolean): string {
  const d = new Date(sec * 1000);
  const intraday = d.getUTCHours() !== 0 || d.getUTCMinutes() !== 0;
  if (intraday) return NPT_TIME.format(d);
  const day = NPT_DAY.format(d);
  return longRange ? day.slice(0, 7) : day.slice(5);
}

async function readHistory(symbol: string, interval: string, countback: number | null, signal: AbortSignal): Promise<Bar[]> {
  const params = new URLSearchParams({ symbol, resolution: interval, adjust: "adj" });
  if (countback != null) params.set("countback", String(countback));
  const res = await fetch(`/api/chart/udf/history?${params}`, { cache: "no-store", signal });
  const data = (await res.json()) as { s?: string; t?: number[]; o?: number[]; h?: number[]; l?: number[]; c?: number[]; v?: number[] };
  const t = data.t ?? [];
  const rows: Bar[] = [];
  for (let i = 0; i < t.length; i++) {
    const o = Number(data.o?.[i]);
    const h = Number(data.h?.[i]);
    const l = Number(data.l?.[i]);
    const c = Number(data.c?.[i]);
    if (![o, h, l, c].every((n) => Number.isFinite(n) && n > 0)) continue;
    rows.push({ t: Number(t[i]), o, h, l, c, v: Number(data.v?.[i]) || 0 });
  }
  return rows;
}

export default function FallbackCandles({ symbol, interval, onIntervalChange }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ x: number; end: number } | null>(null);
  const [bars, setBars] = useState<Bar[]>([]);
  const [name, setName] = useState("");
  const [state, setState] = useState<"loading" | "ready" | "empty" | "error">("loading");
  const [viewCount, setViewCount] = useState(INITIAL_BARS);
  const [viewEnd, setViewEnd] = useState(0);

  useEffect(() => {
    let alive = true;
    const controller = new AbortController();
    const token = Symbol("history");
    setState("loading");
    setBars([]);
    setName(symbol);
    setViewCount(INITIAL_BARS);
    setViewEnd(0);

    (async () => {
      try {
        const first = await readHistory(symbol, interval, INITIAL_BARS, controller.signal);
        if (!alive) return;
        setBars(first);
        setViewCount(Math.max(MIN_BARS, Math.min(INITIAL_BARS, first.length)));
        setViewEnd(first.length);
        setState(first.length ? "ready" : "empty");
        if (first.length < INITIAL_BARS) return;

        // Background pass: make the full stored history reachable without
        // blocking the first visible candle.
        const full = await readHistory(symbol, interval, null, controller.signal);
        if (!alive) return;
        if (full.length > first.length) {
          setBars(full);
          setViewEnd(full.length);
        }
      } catch (e) {
        if (!alive || (e as Error).name === "AbortError") return;
        setState((prev) => (prev === "ready" ? prev : "error"));
      }
    })();

    return () => {
      void token;
      alive = false;
      controller.abort();
    };
  }, [symbol, interval]);

  // Wheel zoom keeps the right edge fixed, so the newest candle stays in view.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el || !bars.length) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      setViewCount((prev) => {
        const factor = e.deltaY > 0 ? 1.08 : 0.93;
        return Math.max(MIN_BARS, Math.min(bars.length, Math.round(prev * factor)));
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [bars.length]);

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    dragRef.current = { x: e.clientX, end: viewEnd || bars.length };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    const wrap = wrapRef.current;
    if (!drag || !wrap || !bars.length) return;
    const plotW = Math.max(40, wrap.clientWidth - 62);
    const step = plotW / Math.max(1, viewCount);
    const shift = Math.round((e.clientX - drag.x) / step);
    const next = Math.max(viewCount, Math.min(bars.length, drag.end - shift));
    setViewEnd(next);
  };

  const onPointerUp = () => {
    dragRef.current = null;
  };

  const resetView = () => {
    setViewCount(Math.max(MIN_BARS, Math.min(INITIAL_BARS, bars.length)));
    setViewEnd(bars.length);
  };

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap || !bars.length) return;
    const width = wrap.clientWidth;
    const height = wrap.clientHeight;
    if (width < 40 || height < 60) {
      requestAnimationFrame(() => draw());
      return;
    }
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const padRight = 62;
    const padBottom = 22;
    const volH = Math.round(height * 0.18);
    const priceH = height - padBottom - volH - 6;
    const plotW = width - padRight;

    const end = viewEnd > 0 ? Math.min(viewEnd, bars.length) : bars.length;
    const start = Math.max(0, end - Math.max(MIN_BARS, viewCount));
    const visible = bars.slice(start, end);
    if (!visible.length) return;
    const lows = visible.map((b) => b.l);
    const highs = visible.map((b) => b.h);
    let min = Math.min(...lows);
    let max = Math.max(...highs);
    if (!Number.isFinite(min) || !Number.isFinite(max) || min <= 0) return;
    const pad = (max - min) * 0.08 || max * 0.02;
    min -= pad;
    max += pad;

    // Leave room at the top so the highest price label is not clipped.
    const top = 12;
    const y = (price: number) => priceH - ((price - min) / (max - min)) * (priceH - top);
    const step = plotW / visible.length;
    const bodyW = Math.max(1, Math.min(11, step * 0.62));

    // Grid and price labels
    ctx.font = "10px system-ui, sans-serif";
    ctx.textBaseline = "middle";
    const gridCount = 5;
    for (let i = 0; i <= gridCount; i++) {
      const price = min + ((max - min) * i) / gridCount;
      const py = y(price);
      ctx.strokeStyle = "#eef2f7";
      ctx.beginPath();
      ctx.moveTo(0, py);
      ctx.lineTo(plotW, py);
      ctx.stroke();
      ctx.fillStyle = "#64748b";
      ctx.fillText(price.toFixed(2), plotW + 6, py);
    }

    // Candles
    visible.forEach((b, i) => {
      const x = i * step + step / 2;
      const up = b.c >= b.o;
      const color = up ? "#087A50" : "#C62828";
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, y(b.h));
      ctx.lineTo(x, y(b.l));
      ctx.stroke();
      const bodyTop = y(Math.max(b.o, b.c));
      const bodyBottom = y(Math.min(b.o, b.c));
      const h = Math.max(1, bodyBottom - bodyTop);
      ctx.fillRect(x - bodyW / 2, bodyTop, bodyW, h);
    });

    // Volume
    const maxVol = Math.max(...visible.map((b) => b.v), 1);
    const volTop = priceH + 6;
    visible.forEach((b, i) => {
      if (!b.v) return;
      const x = i * step + step / 2;
      const h = Math.max(1, (b.v / maxVol) * (volH - 4));
      ctx.fillStyle = b.c >= b.o ? "rgba(8,122,80,0.45)" : "rgba(198,40,40,0.45)";
      ctx.fillRect(x - bodyW / 2, volTop + (volH - 4) - h, bodyW, h);
    });

    // Time labels
    ctx.fillStyle = "#64748b";
    ctx.textBaseline = "top";
    const every = Math.max(1, Math.round(visible.length / Math.max(3, Math.floor(plotW / 76))));
    const spanDays = visible.length > 1 ? (visible[visible.length - 1].t - visible[0].t) / 86_400 : 0;
    const longRange = spanDays > 400;
    visible.forEach((b, i) => {
      if (i % every !== 0) return;
      ctx.fillText(dayLabel(b.t, longRange), i * step, height - padBottom + 5);
    });

    // Last price tag
    const last = visible[visible.length - 1];
    const lastY = y(last.c);
    ctx.strokeStyle = "#0f766e";
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(0, lastY);
    ctx.lineTo(plotW, lastY);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = "#0f766e";
    ctx.fillRect(plotW + 2, lastY - 8, padRight - 4, 16);
    ctx.fillStyle = "#fff";
    ctx.textBaseline = "middle";
    ctx.fillText(last.c.toFixed(2), plotW + 6, lastY);
  }, [bars, viewCount, viewEnd]);

  useEffect(() => {
    draw();
    const wrap = wrapRef.current;
    if (!wrap) return;
    const observer = new ResizeObserver(() => draw());
    observer.observe(wrap);
    return () => observer.disconnect();
  }, [draw]);

  const last = bars[bars.length - 1];
  const prev = bars[bars.length - 2];
  const change = last && prev ? last.c - prev.c : 0;
  const changePct = last && prev ? (change / prev.c) * 100 : 0;

  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      <div className="flex flex-wrap items-center gap-1 border-b border-slate-200 px-2 py-1">
        <span className="truncate text-xs font-bold text-slate-800">{name || symbol}</span>
        {last && (
          <span className={`text-xs font-bold tabular-nums ${change >= 0 ? "text-emerald-700" : "text-red-700"}`}>
            {last.c.toFixed(2)} {change >= 0 ? "+" : ""}{change.toFixed(2)} ({changePct.toFixed(2)}%)
          </span>
        )}
        <div className="ml-auto flex items-center gap-0.5">
          {INTERVALS.map((it) => (
            <button
              key={it}
              type="button"
              onClick={() => onIntervalChange(it)}
              className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                it === interval ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              {LABEL[it]}
            </button>
          ))}
        </div>
      </div>

      <div ref={wrapRef} className="relative min-h-0 flex-1">
        <canvas
          ref={canvasRef}
          className="absolute inset-0 h-full w-full cursor-grab touch-none active:cursor-grabbing"
          aria-label={`${symbol} candle chart`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onDoubleClick={resetView}
        />
        {state !== "ready" && (
          <div className="absolute inset-0 grid place-items-center bg-white/90 px-4 text-center">
            <p className="text-xs text-slate-600">
              {state === "loading" ? "Loading candles from the database…" : state === "empty" ? "No stored bars for this symbol." : "Could not load candles."}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
