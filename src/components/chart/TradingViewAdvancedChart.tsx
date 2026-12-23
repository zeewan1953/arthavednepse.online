"use client";

import { useEffect, useRef, useState } from "react";
import { NepseDatafeed, normalizeSymbol } from "@/lib/tradingview/datafeed";
import { getUnifiedStreamState } from "@/lib/useMarketStream";
import { getMarketSession, getNPTNow } from "@/lib/market-hours";

type TvWidget = {
  onChartReady(cb: () => void): void;
  remove(): void;
};

type TvNamespace = {
  widget: new (options: Record<string, unknown>) => TvWidget;
};

declare global {
  interface Window {
    TradingView?: TvNamespace;
  }
}

let libraryPromise: Promise<void> | null = null;

function loadLibrary(): Promise<void> {
  if (typeof window === "undefined") return Promise.reject(new Error("Browser only"));
  if (window.TradingView?.widget) return Promise.resolve();
  if (libraryPromise) return libraryPromise;
  libraryPromise = new Promise<void>((resolve, reject) => {
    const done = () => {
      if (window.TradingView?.widget) resolve();
      else reject(new Error("Chart library loaded, but TradingView.widget is missing."));
    };
    const existing = document.querySelector<HTMLScriptElement>("script[data-tv-library]");
    if (existing) {
      if (window.TradingView?.widget) resolve();
      else {
        existing.addEventListener("load", done, { once: true });
        existing.addEventListener("error", () => reject(new Error("Could not load the chart library.")), { once: true });
      }
      return;
    }
    const script = document.createElement("script");
    script.src = "/charting_library/charting_library.js";
    script.async = true;
    script.dataset.tvLibrary = "1";
    script.addEventListener("load", done, { once: true });
    script.addEventListener("error", () => reject(new Error("Could not load the chart library.")), { once: true });
    document.head.appendChild(script);
  });
  // Allow a later retry after a network failure.
  libraryPromise.catch(() => {
    libraryPromise = null;
  });
  return libraryPromise;
}

const CHART_NAME = "TradingView Advanced Chart";
const SECTION_NAME = "DHI ATR Resistance";

const NPT_CLOCK = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Kathmandu",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

function mark(name: string): void {
  try {
    performance.mark(name);
  } catch {
    /* marks are optional diagnostics */
  }
}

export default function TradingViewAdvancedChart({
  symbol: initialSymbol = "NEPSE INDEX",
  interval: initialInterval = "1D",
}: {
  symbol?: string;
  interval?: string;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState<{ label: string; at: string | null }>({ label: "Connecting", at: null });

  // Footer status is real: it reads the same market socket the datafeed uses.
  // Updated every 5 s instead of on every tick, so the chart never re-renders
  // on a 250 ms stream flush.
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
      const fresh = Boolean(
        state?.connected &&
          state.lastMessageAt &&
          Date.now() - state.lastMessageAt < 90_000,
      );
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
    setStatus("loading");
    setError(null);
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
            // Exact app tokens: --profit #087A50, --loss #C62828.
            "mainSeriesProperties.candleStyle.upColor": "#087A50",
            "mainSeriesProperties.candleStyle.downColor": "#C62828",
            "mainSeriesProperties.candleStyle.borderUpColor": "#087A50",
            "mainSeriesProperties.candleStyle.borderDownColor": "#C62828",
            "mainSeriesProperties.candleStyle.wickUpColor": "#087A50",
            "mainSeriesProperties.candleStyle.wickDownColor": "#C62828",
          },
        };

        widget = new window.TradingView.widget(options);
        widget.onChartReady(() => {
          if (disposed) return;
          ready = true;
          window.clearTimeout(timeout);
          mark("tv:chart-ready");
          try {
            performance.measure("tv:startup", "tv:init-start", "tv:chart-ready");
          } catch {
            /* ignore */
          }
          setStatus("ready");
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
      try {
        widget?.remove();
      } catch {
        /* already removed */
      }
    };
  }, [initialSymbol, initialInterval]);

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-white text-slate-900">
      <header className="flex flex-wrap items-center justify-between gap-1 border-b border-slate-200 px-3 py-1.5">
        <div className="flex min-w-0 items-center gap-2">
          <a href="/dashboard" className="text-sm font-bold text-slate-500 hover:text-slate-900" aria-label="Back to dashboard">
            ←
          </a>
          <h1 className="truncate text-sm font-extrabold tracking-tight">{SECTION_NAME}</h1>
          <span className="hidden rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 sm:inline">
            {CHART_NAME}
          </span>
        </div>
        <span className="text-[10px] font-medium text-slate-500">NEPSE · Asia/Kathmandu</span>
      </header>

      <div className="relative min-h-0 flex-1">
        <div
          ref={hostRef}
          className="absolute inset-0 [&_iframe]:!h-full [&_iframe]:!w-full"
          aria-label={`${CHART_NAME} — ${SECTION_NAME}`}
        />

        {status === "loading" && (
          <div className="absolute inset-0 grid place-items-center bg-white">
            <div className="text-center">
              <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-slate-200 border-t-slate-700" />
              <p className="mt-3 text-xs font-medium text-slate-600">Loading {CHART_NAME}…</p>
            </div>
          </div>
        )}

        {status === "error" && (
          <div className="absolute inset-0 grid place-items-center bg-white px-4">
            <div className="max-w-md rounded-xl border border-red-200 bg-red-50 p-4 text-center">
              <p className="text-sm font-bold text-red-800">Chart could not load</p>
              <p className="mt-1 text-xs text-red-700">{error}</p>
              <p className="mt-2 text-[11px] text-red-600">
                Other dashboard pages keep working. Chart data is served by the app&apos;s own NEPSE data engine.
              </p>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="mt-3 rounded-lg bg-red-700 px-4 py-1.5 text-xs font-bold text-white hover:bg-red-800"
              >
                Reload chart
              </button>
            </div>
          </div>
        )}
      </div>

      {/* The library draws its own logo in the bottom-left corner. Reserve that
          space so the required attribution stays readable and uncovered. */}
      <footer className="relative z-20 flex flex-wrap items-center justify-between gap-1 border-t border-slate-200 py-1.5 pl-12 pr-3 text-[11px] text-slate-500">
        <a
          href="https://www.tradingview.com/"
          target="_blank"
          rel="noopener noreferrer"
          className="font-semibold text-slate-700 underline decoration-slate-300 underline-offset-2 hover:text-slate-900"
        >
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
