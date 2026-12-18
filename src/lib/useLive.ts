"use client";
import { useCallback, useEffect, useRef, useState } from "react";

type State<T> = {
  data: T | null;
  error: string | null;
  loading: boolean;
  updatedAt: number | null;
};

// Re-export from shared market-hours utility
export { isNepseMarketOpen } from "@/lib/market-hours";
import { isNepseMarketOpen } from "@/lib/market-hours";

// Returns true when a payload has no real content (empty arrays / null).
// Such a payload must never replace already-shown data.
function isEmptyPayload(j: unknown): boolean {
  if (j == null) return true;
  if (Array.isArray(j)) return j.length === 0;
  if (typeof j === "object") {
    for (const v of Object.values(j as Record<string, unknown>)) {
      if (Array.isArray(v) && v.length > 0) return false;
      if (v && typeof v === "object" && Object.keys(v as object).length > 0) return false;
      if (typeof v === "string" && v.length > 0) return false;
      if (typeof v === "number" && v !== 0) return false;
      if (typeof v === "boolean" && v === true) return false;
    }
    return true;
  }
  return false;
}

// Polls a JSON endpoint on an interval. Used for live market data — fast while
// the NEPSE market is open, slower when closed.
// Now hydrates from localStorage so data never disappears on refresh/navigation,
// and keeps old data on fetch failure or an empty response.
export function usePoll<T>(url: string, intervalMs: number): State<T> & { refresh: () => void } {
  const storageKey = `upoll:${url}`;
  const [state, setState] = useState<State<T>>({
    data: null,
    error: null,
    loading: true,
    updatedAt: null,
  });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const alive = useRef(true);
  const loadGen = useRef(0);
  const hydrated = useRef(false);
  const dataRef = useRef<T | null>(null);

  // Hydrate from localStorage on client only — prevents hydration mismatch
  useEffect(() => {
    if (hydrated.current) return;
    hydrated.current = true;
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        dataRef.current = parsed.data as T;
        setState({ data: parsed.data as T, error: null, loading: false, updatedAt: parsed.updatedAt as number });
      }
    } catch { /* ignore */ }
  }, [storageKey]);

  const load = useCallback(async () => {
    if (!url) return;
    if (document.visibilityState === "hidden") return;
    const thisGen = ++loadGen.current;
    try {
      const res = await fetch(url, { cache: "no-store", keepalive: true });
      const json = await res.json();
      if (thisGen !== loadGen.current) return;
      if (!res.ok) {
        // Keep old data on failure
        setState((s) => ({ ...s, error: json?.error ?? `HTTP ${res.status}`, loading: false }));
      } else if (isEmptyPayload(json) && dataRef.current != null) {
        // Empty response must not wipe the data already on screen.
        setState((s) => ({ ...s, error: null, loading: false }));
      } else {
        const now = Date.now();
        dataRef.current = json as T;
        try { localStorage.setItem(storageKey, JSON.stringify({ data: json, updatedAt: now })); } catch { /* quota */ }
        setState({ data: json as T, error: null, loading: false, updatedAt: now });
      }
    } catch (e) {
      if (thisGen === loadGen.current)
        setState((s) => ({ ...s, error: (e as Error).message, loading: false }));
    }
  }, [url, storageKey]);

  useEffect(() => {
    alive.current = true;
    load();
    if (intervalMs <= 0) return;
    const tick = async () => {
      await load();
      if (alive.current) timer.current = setTimeout(tick, intervalMs);
    };
    timer.current = setTimeout(tick, intervalMs);
    return () => {
      alive.current = false;
      if (timer.current) clearTimeout(timer.current);
    };
  }, [load, intervalMs]);

  return { ...state, refresh: load };
}

// Persistent poll with market-hours awareness (unchanged)
export function usePersistentPoll<T>(
  url: string,
  marketIntervalMs: number,
): State<T> & { refresh: () => void; isMarketOpen: boolean } {
  const storageKey = `ppoll:${url}`;
  const FIVE_MIN = 5 * 60 * 1000;

  const [state, setState] = useState<State<T>>({
    data: null,
    error: null,
    loading: true,
    updatedAt: null,
  });
  const [marketOpen, setMarketOpen] = useState(() => isNepseMarketOpen());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const alive = useRef(true);
  const hydrated = useRef(false);

  useEffect(() => {
    if (hydrated.current) return;
    hydrated.current = true;
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        setState({ data: parsed.data as T, error: null, loading: false, updatedAt: parsed.updatedAt as number });
      }
    } catch { /* ignore */ }
  }, [storageKey]);
  const load = useCallback(async () => {
    if (!url) return;
    try {
      const res = await fetch(url, { cache: "no-store" });
      const json = await res.json();
      if (!alive.current) return;
      if (!res.ok) {
        setState((s) => ({ ...s, error: json?.error ?? `HTTP ${res.status}`, loading: false }));
      } else if (isEmptyPayload(json)) {
        // Empty response must not wipe the data already on screen.
        setState((s) => ({ ...s, error: null, loading: false }));
      } else {
        const newData = json as T;
        const now = Date.now();
        try { localStorage.setItem(storageKey, JSON.stringify({ data: newData, updatedAt: now })); } catch { /* quota */ }
        setState({ data: newData, error: null, loading: false, updatedAt: now });
      }
    } catch (e) {
      if (alive.current)
        setState((s) => ({ ...s, error: (e as Error).message, loading: false }));
    }
  }, [url, storageKey]);

  useEffect(() => {
    alive.current = true;

    const checkMarket = () => setMarketOpen(isNepseMarketOpen());
    checkMarket();
    const marketCheckTimer = setInterval(checkMarket, 30_000);

    const tick = async () => {
      await load();
      if (alive.current && isNepseMarketOpen()) {
        timer.current = setTimeout(tick, marketIntervalMs);
      } else {
        timer.current = setTimeout(tick, FIVE_MIN);
      }
    };

    tick();

    return () => {
      alive.current = false;
      if (timer.current) clearTimeout(timer.current);
      clearInterval(marketCheckTimer);
    };
  }, [load, marketIntervalMs]);

  return { ...state, refresh: load, isMarketOpen: marketOpen };
}
