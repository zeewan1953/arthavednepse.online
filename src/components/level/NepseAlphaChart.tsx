"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";

/**
 * TradingView Advanced Real-Time Chart — the same chart nepsealpha.com
 * shows on /nepse-chart — embedded in Level Trading.
 *
 * Data comes only from this site's own stores:
 *   - Widget datafeed: /api/datafeed (NepseDatafeed in src/lib/datafeed.ts)
 *     → stored stock_daily_ohlcv / intraday candles. Daily works for every
 *     listed stock; intraday works where stored intraday candles exist.
 *   - Symbol search inside the chart uses the same /api/datafeed search.
 * The TradingView attribution link ("{symbol} Chart by TradingView") is
 * kept visible under the chart, as TradingView's free embed requires.
 * No nepsealpha code, data or assets are used — only the official free
 * TradingView widget, pointed at our own datafeed.
 */

declare global {
  interface Window {
    TradingView?: any;
  }
}

let scriptPromise: Promise<boolean> | null = null;
function loadTvScript(): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  if (window.TradingView?.widget) return Promise.resolve(true);
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise((resolve) => {
    const s = document.createElement("script");
    s.src = "https://s3.tradingview.com/tv.js";
    s.async = true;
    s.onload = () => resolve(true);
    s.onerror = () => {
      scriptPromise = null;
      resolve(false);
    };
    document.head.appendChild(s);
  });
  return scriptPromise;
}

const CONTAINER_ID = "lt_tv_chart_container";

export default function NepseAlphaChart({ height = 620 }: { height?: number }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [retryTick, setRetryTick] = useState(0);

  useEffect(() => {
    let alive = true;
    let widget: any = null;
    setStatus("loading");

    (async () => {
      const ok = await loadTvScript();
      if (!alive) return;
      if (!ok || !window.TradingView?.widget || !wrapRef.current) {
        setStatus("error");
        return;
      }
      // Fresh container each mount/retry.
      wrapRef.current.innerHTML = `<div id="${CONTAINER_ID}" style="height:100%;width:100%;"></div>`;
      try {
        const { NepseDatafeed } = await import("@/lib/datafeed");
        if (!alive || !wrapRef.current) return;
        widget = new window.TradingView.widget({
          container_id: CONTAINER_ID,
          datafeed: new NepseDatafeed(),
          library_path: "https://s3.tradingview.com/tv/",
          symbol: "NEPSE",
          interval: "D",
          timezone: "Asia/Kathmandu",
          theme: "light",
          style: "1",
          locale: "en",
          toolbar_bg: "#f1f3f6",
          enable_publishing: false,
          allow_symbol_change: true,
          withdateranges: true,
          hide_side_toolbar: false,
          show_popup_button: true,
          popup_width: "1000",
          popup_height: "650",
          studies: ["STD;SMA", "STD;EMA", "STD;MACD", "STD;RSI", "STD;BB", "STD;Volume"],
          onChartReady: () => {
            if (alive) setStatus("ready");
          },
        });
      } catch {
        if (alive) setStatus("error");
      }
    })();

    return () => {
      alive = false;
      try {
        widget?.remove?.();
      } catch {
        /* widget cleanup is best-effort */
      }
      if (wrapRef.current) wrapRef.current.innerHTML = "";
    };
  }, [retryTick]);

  return (
    <section aria-label="NEPSE Chart (TradingView)" className="mb-4 rounded-xl border border-border bg-surface">
      <div className="border-b border-border px-3 py-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-foreground">NEPSE Chart</h2>
            <p className="mt-0.5 text-[11px] text-muted">
              TradingView chart, nepsealpha.com/nepse-chart जस्तै — search, timeframe (1m–1M), chart type, Indicators (FX), drawings सबै chart भित्र छ।
              Data हाम्रो stored database बाट।
            </p>
          </div>
          <Link
            href="/chart?symbol=NEPSE"
            className="shrink-0 rounded-md border border-border px-2.5 py-1 text-[11px] font-semibold text-muted hover:bg-surface-2 hover:text-foreground"
          >
            हाम्रो chart →
          </Link>
        </div>
      </div>

      <div className="px-2 py-2 sm:px-3">
        <div
          ref={wrapRef}
          className="tradingview-widget-container relative w-full overflow-hidden rounded-lg border border-border bg-white"
          style={{ height }}
        >
          {status === "loading" && (
            <div className="absolute inset-0 flex items-center justify-center text-xs text-muted">
              TradingView chart लोड हुँदैछ…
            </div>
          )}
          {status === "error" && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-4 text-center">
              <p className="text-xs text-down">TradingView chart लोड हुन सकेन।</p>
              <p className="text-[11px] text-muted">Internet connection जाँच्नुहोस्।</p>
              <button
                onClick={() => setRetryTick((v) => v + 1)}
                className="rounded-md border border-border px-3 py-1 text-[11px] font-semibold text-foreground hover:bg-surface-2"
              >
                Retry
              </button>
            </div>
          )}
        </div>

        <div className="tradingview-widget-copyright mt-1 text-[10px] text-muted">
          <a
            href="https://www.tradingview.com/symbols/NEPSE/"
            rel="noopener nofollow"
            target="_blank"
            className="hover:text-primary hover:underline"
          >
            NEPSE Chart
          </a>{" "}
          by TradingView · Data: ARTHAVED NEPSE stored candles
        </div>

        <p className="mt-1 text-[10px] leading-snug text-muted">
          Daily सबै शेयरमा काम गर्छ। Intraday (1m–4h) stored intraday candles भएको शेयरमा मात्र देखिन्छ — नभएमा chart मा “No data” देखाउँछ, invented candles बनाइँदैन।
        </p>
      </div>
    </section>
  );
}
