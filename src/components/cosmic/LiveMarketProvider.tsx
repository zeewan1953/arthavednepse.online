"use client";
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { readSnapshot, writeSnapshot } from "@/lib/clientCache";
import { useMarketStream } from "@/lib/useMarketStream";
import { getMarketSession, getNPTNow } from "@/lib/market-hours";
import type { MarketFields } from "@/lib/gateway/market-gateway";

export type LiveSummary = {
  nepseIndex?: number;
  change?: number;
  changePct?: number;
  trend?: string;
  rsi?: number | null;
  macd?: { histogram?: number } | null;
  atr?: number | null;
  pivot?: { p: number; s1: number; s2: number; r1: number; r2: number } | null;
  upCount?: number;
  downCount?: number;
  flatCount?: number;
  totalVolume?: number;
  totalValue?: number;
  totalTransactions?: number;
  dayHigh?: number;
  dayLow?: number;
  previousClose?: number;
  fearGreed?: number | null;
  fearGreedLabel?: string;
  recommendation?: string;
  sentiment?: string;
  generatedAt?: number;
  syncOk?: boolean;
  syncedAt?: number | null;
  /** Trade date of the index value shown (e.g. "2026-12-22"). */
  sessionDate?: string;
};

type Ctx = {
  summary: LiveSummary | null;
  ok: boolean;
  lastUpdated: number | null;
  /** True while the shown summary is the persisted snapshot and no fresh
   *  response has arrived yet (or the latest request failed). */
  stale: boolean;
};

const LiveMarketContext = createContext<Ctx>({ summary: null, ok: false, lastUpdated: null, stale: false });

export const SUMMARY_CACHE_KEY = "market:summary:v1";
/** Restored summary may be shown for at most this long after a reload. */
const SUMMARY_CACHE_TTL_MS = 10 * 60_000;
// The index and breadth come from the socket. This endpoint only adds the
// heavier summary fields (RSI, ATR, pivots). It refreshes every 10 s while
// the market is open, so those fields move with the session.
const POLL_OPEN_MS = 10_000;
const POLL_CLOSED_MS = 60_000;
const pollMs = () => {
  try {
    const session = getMarketSession(getNPTNow());
    return session === "open" || session === "pre-open" ? POLL_OPEN_MS : POLL_CLOSED_MS;
  } catch {
    return POLL_CLOSED_MS;
  }
};

type PersistedSummary = { summary: LiveSummary; savedAt: number };

function isLiveSummary(d: unknown): d is LiveSummary {
  return typeof d === "object" && d !== null && (typeof (d as LiveSummary).nepseIndex === "number" || typeof (d as LiveSummary).generatedAt === "number");
}

export function LiveMarketProvider({ children }: { children: React.ReactNode }) {
  const stream = useMarketStream();
  const [summary, setSummary] = useState<LiveSummary | null>(null);
  const [ok, setOk] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const [stale, setStale] = useState(false);
  const loadRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    let alive = true;
    let busy = false;
    const ctrl = new AbortController();

    // Show the last valid summary immediately after a reload while the fresh
    // request is in flight. Runs in an effect (client-only), so SSR HTML is
    // unchanged and there is no hydration mismatch.
    const snap = readSnapshot<PersistedSummary>(SUMMARY_CACHE_KEY, {
      maxAgeMs: SUMMARY_CACHE_TTL_MS,
      validate: (d) => typeof d === "object" && d !== null && isLiveSummary((d as PersistedSummary).summary),
    });
    if (snap && alive) {
      setSummary(snap.data.summary);
      setOk(true);
      setLastUpdated(snap.data.savedAt ?? snap.savedAt);
      setStale(true);
      const r = streamIndexRef.current;
      if (r && r.ltp != null) {
        setSummary((prev) => prev ? { ...prev, nepseIndex: r.ltp ?? prev.nepseIndex, changePct: r.pct ?? prev.changePct, change: (r.ltp != null && r.open != null) ? r.ltp - r.open : prev.change, dayHigh: r.high ?? prev.dayHigh, dayLow: r.low ?? prev.dayLow, previousClose: r.open ?? prev.previousClose } as LiveSummary : prev);
      }
    }

    const load = async () => {
      if (busy || document.visibilityState === "hidden") return;
      busy = true;
      try {
        const r = await fetch("/api/nepse-summary", { signal: ctrl.signal, cache: "no-store" });
        if (!alive) return;
        if (r.ok) {
          const json = (await r.json()) as LiveSummary;
          if (!alive) return;
          if (isLiveSummary(json)) {
            const now = Date.now();
            setSummary(json);
            const r = streamIndexRef.current;
            if (r && r.ltp != null) {
              setSummary((prev) => prev ? { ...prev, nepseIndex: r.ltp ?? prev.nepseIndex, changePct: r.pct ?? prev.changePct, change: (r.ltp != null && r.open != null) ? r.ltp - r.open : prev.change, dayHigh: r.high ?? prev.dayHigh, dayLow: r.low ?? prev.dayLow, previousClose: r.open ?? prev.previousClose } as LiveSummary : prev);
            }
            setOk(true);
            setLastUpdated(now);
            setStale(false);
            writeSnapshot(SUMMARY_CACHE_KEY, { summary: json, savedAt: now } satisfies PersistedSummary, { ttlMs: SUMMARY_CACHE_TTL_MS });
          }
        } else if (alive) {
          // Keep the previous summary on failure; it just stays marked stale.
          setStale(true);
        }
      } catch {
        if (alive) setStale(true);
      } finally { busy = false; }
    };
    void load();
    loadRef.current = load;
    // Self-arming timer: each cycle uses the interval for the current session,
    // so an open market is polled every 10 s and a closed one every 60 s.
    let timer: number | null = null;
    const loop = () => {
      timer = window.setTimeout(async () => {
        if (!alive) return;
        await load();
        if (alive) loop();
      }, pollMs());
    };
    loop();
    const onVis = () => { if (document.visibilityState === "visible") void load(); };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      alive = false;
      ctrl.abort();
      if (timer) window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  const streamIndexRef = useRef<MarketFields | null>(null);
  // Merge the real-time NEPSE index row from the market stream into the
  // summary so the HUD updates without waiting for the polled endpoint.
  // Only while the market trades: when it is closed, the stream row is a
  // stored copy and the summary holds the authoritative last close.
  useEffect(() => {
    const row = stream.rows.get("NEPSE");
    if (!row || row.ltp == null) return;
    try {
      const session = getMarketSession(getNPTNow());
      if (session !== "open" && session !== "pre-open") return;
    } catch { return; }
    streamIndexRef.current = row;
    // Only publish a new summary object when a displayed value really changed.
    // Without this guard the context re-rendered the HUD on every 250 ms
    // socket flush, which is wasted work when the tick did not move.
    setSummary((prev) => {
      if (!prev) return { generatedAt: Date.now(), nepseIndex: row.ltp ?? undefined } as LiveSummary;
      const nextIndex = row.ltp ?? prev.nepseIndex;
      const nextPct = row.pct ?? prev.changePct;
      const nextChange = (row.ltp != null && row.open != null) ? row.ltp - row.open : prev.change;
      const nextHigh = row.high ?? prev.dayHigh;
      const nextLow = row.low ?? prev.dayLow;
      const nextPrev = row.open ?? prev.previousClose;
      if (
        nextIndex === prev.nepseIndex &&
        nextPct === prev.changePct &&
        nextChange === prev.change &&
        nextHigh === prev.dayHigh &&
        nextLow === prev.dayLow &&
        nextPrev === prev.previousClose
      ) {
        return prev;
      }
      return {
        ...prev,
        nepseIndex: nextIndex,
        changePct: nextPct,
        change: nextChange,
        dayHigh: nextHigh,
        dayLow: nextLow,
        previousClose: nextPrev,
      } as LiveSummary;
    });
    setOk(true);
    setLastUpdated(Date.now());
    setStale(false);
  }, [stream.rows]);

  const value = useMemo<Ctx>(() => ({ summary, ok, lastUpdated, stale }), [summary, ok, lastUpdated, stale]);

  return <LiveMarketContext.Provider value={value}>{children}</LiveMarketContext.Provider>;
}

export function useLiveSummary() {
  return useContext(LiveMarketContext);
}
