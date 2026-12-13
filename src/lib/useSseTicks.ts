"use client";
import { useEffect, useRef, useState } from "react";

export type SseTick = {
  symbol?: string;
  price?: number;
  volume?: number;
  ts?: number;
  change?: number;
  pctChange?: number;
  prevClose?: number;
};

/**
 * SSE tick stream from /api/stream, batch-flushed every `batchMs`.
 * Many ticks may arrive per second; we keep only the latest per symbol
 * and update state once per batch window, so React does not re-render
 * on every tick. `getTick()` also exposes the newest value synchronously.
 */
export function useSseTicks(symbol: string, batchMs = 250) {
  const [ticks, setTicks] = useState<Map<string, SseTick>>(new Map());
  const [connected, setConnected] = useState(false);
  const pending = useRef<Map<string, SseTick>>(new Map());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const esRef = useRef<EventSource | null>(null);

  useEffect(() => {
    if (!symbol) return;
    let alive = true;
    const flush = () => {
      if (!alive || pending.current.size === 0) return;
      setTicks((prev) => {
        const next = new Map(prev);
        pending.current.forEach((v, k) => next.set(k, v));
        return next;
      });
      pending.current.clear();
    };
    const schedule = () => {
      if (timer.current) return;
      timer.current = setTimeout(() => {
        timer.current = null;
        flush();
      }, batchMs);
    };

    const es = new EventSource(`/api/stream?symbol=${encodeURIComponent(symbol)}`);
    esRef.current = es;
    es.onopen = () => alive && setConnected(true);
    es.onerror = () => alive && setConnected(false);
    es.addEventListener("tick", (e) => {
      try {
        const d = JSON.parse((e as MessageEvent).data) as SseTick;
        if (d.symbol) {
          pending.current.set(d.symbol, d);
          schedule();
        }
      } catch {
        /* ignore malformed tick */
      }
    });
    return () => {
      alive = false;
      es.close();
      esRef.current = null;
      if (timer.current) clearTimeout(timer.current);
    };
  }, [symbol, batchMs]);

  const getTick = (sym: string) =>
    pending.current.get(sym) ?? ticks.get(sym) ?? null;

  return { ticks, connected, getTick, latest: ticks.get(symbol) ?? null };
}
