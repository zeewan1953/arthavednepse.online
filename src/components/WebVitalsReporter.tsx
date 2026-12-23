"use client";
import { useEffect } from "react";

/**
 * Tiny Web Vitals reporter. It uses the browser Performance APIs only, so it
 * adds no dependency and no render work. One summary is sent per page view to
 * /api/telemetry/vitals after the page is hidden or 20 s pass.
 *
 * Metrics:
 *  - LCP: largest contentful paint (ms)
 *  - CLS: cumulative layout shift (score)
 *  - INP: longest interaction event duration seen (ms) — the input part of INP
 *  - TTFB: navigation response start (ms)
 */
export default function WebVitalsReporter() {
  useEffect(() => {
    if (typeof window === "undefined" || typeof PerformanceObserver === "undefined") return;
    if (process.env.NODE_ENV !== "production") return;

    let lcp = 0;
    let cls = 0;
    let inp = 0;
    let ttfb = 0;
    let sent = false;

    try {
      const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
      if (nav) ttfb = Math.max(0, Math.round(nav.responseStart - nav.requestStart));
    } catch {
      /* ignore */
    }

    const observers: PerformanceObserver[] = [];
    const observe = (type: string, cb: (entries: PerformanceEntryList) => void, extra?: Record<string, unknown>) => {
      try {
        const o = new PerformanceObserver((list) => cb(list.getEntries()));
        o.observe({ type, buffered: true, ...extra } as PerformanceObserverInit);
        observers.push(o);
      } catch {
        /* type unsupported in this browser */
      }
    };

    observe("largest-contentful-paint", (entries) => {
      const last = entries[entries.length - 1];
      if (last) lcp = Math.round(last.startTime);
    });
    observe("layout-shift", (entries) => {
      for (const e of entries) {
        const shift = e as PerformanceEntry & { value?: number; hadRecentInput?: boolean };
        if (!shift.hadRecentInput) cls += shift.value ?? 0;
      }
    });
    observe(
      "event",
      (entries) => {
        for (const e of entries) {
          const ev = e as PerformanceEntry & { duration?: number; name?: string };
          if (ev.name !== "click" && ev.name !== "keydown" && ev.name !== "pointerup") continue;
          inp = Math.max(inp, Math.round(ev.duration ?? 0));
        }
      },
      { durationThreshold: 40 },
    );

    const send = () => {
      if (sent) return;
      sent = true;
      const body = JSON.stringify({
        path: location.pathname,
        lcp,
        cls: Math.round(cls * 1000) / 1000,
        inp,
        ttfb,
        at: Date.now(),
      });
      try {
        if (navigator.sendBeacon) navigator.sendBeacon("/api/telemetry/vitals", body);
        else void fetch("/api/telemetry/vitals", { method: "POST", body, keepalive: true });
      } catch {
        /* never let telemetry break the page */
      }
      for (const o of observers) o.disconnect();
    };

    const timer = window.setTimeout(send, 20_000);
    const onHide = () => {
      if (document.visibilityState === "hidden") send();
    };
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onHide);
      for (const o of observers) o.disconnect();
    };
  }, []);

  return null;
}
