"use client";
import { useEffect, useRef, useState } from "react";
import { buildStats, type Movers, type Summary, type UniverseStats } from "./universeStats";
import { useLiveSummary, type LiveSummary } from "./LiveMarketProvider";

export type { UniverseStats };

const CACHE_KEY = "universe:stats:v2";
const REFRESH_MS = 45_000;

function readLots(): number {
  try {
    const raw = localStorage.getItem("darisir.lots");
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.length : 0;
  } catch {
    return 0;
  }
}

/**
 * Live section stats for the Market Universe planets.
 * Consumes the shared live market summary (single poller) and fetches movers only.
 */
export function useUniverseStats(initial?: UniverseStats): UniverseStats {
  const { summary: liveSummary } = useLiveSummary();
  const [stats, setStats] = useState<UniverseStats>(initial ?? {});
  const [movers, setMovers] = useState<Movers | null>(null);
  const alive = useRef(true);
  const ctrl = useRef<AbortController | null>(null);
  const lotsRef = useRef(0);

  useEffect(() => {
    alive.current = true;
    const lots = readLots();
    lotsRef.current = lots;
    if (lots > 0) {
      setStats((prev) => ({ ...prev, pluto: `${lots} ${lots === 1 ? "holding" : "holdings"}` }));
    }

    try {
      const cached = sessionStorage.getItem(CACHE_KEY);
      if (cached) {
        const parsed = JSON.parse(cached) as { stats?: UniverseStats; lots?: number };
        if (parsed.stats) {
          setStats((prev) => ({
            ...(initial ?? {}),
            ...parsed.stats,
            ...(parsed.lots ? { pluto: `${parsed.lots} ${parsed.lots === 1 ? "holding" : "holdings"}` } : {}),
            ...prev,
          }));
        }
      }
    } catch { /* ignore */ }

    const loadMovers = async () => {
      if (document.visibilityState === "hidden") return;
      ctrl.current?.abort();
      const c = new AbortController();
      ctrl.current = c;
      const timer = window.setTimeout(() => c.abort(), 8000);
      try {
        const mRes = await fetch("/api/movers", { signal: c.signal, cache: "no-store" }).catch(() => null);
        if (!alive.current) return;
        const mv = mRes && mRes.ok ? ((await mRes.json()) as Movers) : null;
        if (mv) setMovers(mv);
      } catch { /* keep */ }
      finally { window.clearTimeout(timer); }
    };

    void loadMovers();
    const id = window.setInterval(loadMovers, REFRESH_MS);
    const onVis = () => { if (document.visibilityState === "visible") void loadMovers(); };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      alive.current = false;
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
      ctrl.current?.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Rebuild stats whenever summary or movers change.
  useEffect(() => {
    if (!liveSummary && !movers) return;
    const next = buildStats((liveSummary as Summary) ?? null, movers, lotsRef.current);
    if (Object.keys(next).length) {
      setStats(next);
      try { sessionStorage.setItem(CACHE_KEY, JSON.stringify({ stats: next, lots: lotsRef.current })); } catch { /* quota */ }
    }
  }, [liveSummary, movers]);

  return stats;
}
