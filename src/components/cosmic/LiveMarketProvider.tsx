"use client";
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { readSnapshot, writeSnapshot } from "@/lib/clientCache";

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
const POLL_MS = 15_000;

type PersistedSummary = { summary: LiveSummary; savedAt: number };

function isLiveSummary(d: unknown): d is LiveSummary {
  return typeof d === "object" && d !== null && (typeof (d as LiveSummary).nepseIndex === "number" || typeof (d as LiveSummary).generatedAt === "number");
}

export function LiveMarketProvider({ children }: { children: React.ReactNode }) {
  const [summary, setSummary] = useState<LiveSummary | null>(null);
  const [ok, setOk] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const [stale, setStale] = useState(false);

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
    const id = window.setInterval(load, POLL_MS);
    const onVis = () => { if (document.visibilityState === "visible") void load(); };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      alive = false;
      ctrl.abort();
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  const value = useMemo<Ctx>(() => ({ summary, ok, lastUpdated, stale }), [summary, ok, lastUpdated, stale]);

  return <LiveMarketContext.Provider value={value}>{children}</LiveMarketContext.Provider>;
}

export function useLiveSummary() {
  return useContext(LiveMarketContext);
}
