"use client";
import { useEffect, useRef, useState } from "react";
import { buildStats, type Movers, type Summary, type UniverseStats } from "./universeStats";
import { useLiveSummary, type LiveSummary } from "./LiveMarketProvider";
import { readSnapshot, writeSnapshot } from "@/lib/clientCache";
import { isNepseMarketOpen } from "@/lib/market-hours";

export type { UniverseStats };

const CACHE_KEY = "universe:stats:v2";
const CACHE_TTL_MS = 10 * 60_000;
/** Movers refresh: fast while the market trades, slow when it is closed. */
const REFRESH_OPEN_MS = 15_000;
const REFRESH_CLOSED_MS = 5 * 60_000;
const refreshMs = () => {
  try {
    return isNepseMarketOpen() ? REFRESH_OPEN_MS : REFRESH_CLOSED_MS;
  } catch {
    return REFRESH_CLOSED_MS;
  }
};

function readLots(): number {
  try {
    const raw = localStorage.getItem("darisir.lots");
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.length : 0;
  } catch {
    return 0;
  }
}

function lotsLabel(lots: number): string {
  return `${lots} ${lots === 1 ? "holding" : "holdings"}`;
}

/**
 * Live section stats for the Market Universe planets.
 * Consumes the shared live market summary (single poller). When the parent
 * already supplies movers (server-rendered + polled once), those are reused
 * instead of fetching /api/movers a second time.
 */
export function useUniverseStats(initial?: UniverseStats, externalMovers?: Movers | null): UniverseStats {
  const { summary: liveSummary } = useLiveSummary();
  const [stats, setStats] = useState<UniverseStats>(initial ?? {});
  const [movers, setMovers] = useState<Movers | null>(null);
  const alive = useRef(true);
  const ctrl = useRef<AbortController | null>(null);
  const lotsRef = useRef(0);
  const hasExternalMovers = !!externalMovers && Object.keys(externalMovers).length > 0;

  useEffect(() => {
    alive.current = true;
    const lots = readLots();
    lotsRef.current = lots;
    if (lots > 0) {
      setStats((prev) => ({ ...prev, pluto: lotsLabel(lots) }));
    }

    // Restore last computed stats immediately after a reload; the fresh values
    // replace them as soon as the live summary / movers arrive.
    const cached = readSnapshot<{ stats?: UniverseStats; lots?: number }>(CACHE_KEY, {
      maxAgeMs: CACHE_TTL_MS,
      validate: (d) => typeof d === "object" && d !== null && typeof (d as { stats?: unknown }).stats === "object",
    });
    if (cached?.data.stats) {
      const parsed = cached.data;
      setStats((prev) => ({
        ...(initial ?? {}),
        ...(parsed.stats ?? {}),
        ...(parsed.lots ? { pluto: lotsLabel(parsed.lots) } : {}),
        ...prev,
      }));
    }

    return () => {
      alive.current = false;
      ctrl.current?.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Poll /api/movers even when the parent supplied the first paint. The
  // server-rendered copy is a starting point, not a live feed: without this
  // poll the movers panel never changed until a full page refresh.
  useEffect(() => {
    let active = true;
    const loadMovers = async () => {
      if (document.visibilityState === "hidden") return;
      ctrl.current?.abort();
      const c = new AbortController();
      ctrl.current = c;
      const timer = window.setTimeout(() => c.abort(), 8000);
      try {
        const mRes = await fetch("/api/movers", { signal: c.signal, cache: "no-store" }).catch(() => null);
        if (!active) return;
        const mv = mRes && mRes.ok ? ((await mRes.json()) as Movers) : null;
        if (mv && Object.keys(mv).length) setMovers(mv);
      } catch { /* keep previous */ }
      finally { window.clearTimeout(timer); }
    };
    void loadMovers();
    // Re-arm after every run, so the interval follows the market session
    // (15 s while open, 5 min when closed) instead of a fixed number.
    let timer: number | null = null;
    const loop = () => {
      timer = window.setTimeout(async () => {
        if (!active) return;
        await loadMovers();
        if (active) loop();
      }, refreshMs());
    };
    loop();
    const onVis = () => { if (document.visibilityState === "visible") void loadMovers(); };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      active = false;
      if (timer) window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVis);
      ctrl.current?.abort();
    };
  }, []);

  const effectiveMovers = movers ?? (hasExternalMovers ? (externalMovers as Movers) : null);

  // Rebuild stats whenever summary or movers change.
  useEffect(() => {
    if (!liveSummary && !effectiveMovers) return;
    const next = buildStats((liveSummary as Summary) ?? null, effectiveMovers, lotsRef.current);
    if (Object.keys(next).length) {
      setStats(next);
      writeSnapshot(CACHE_KEY, { stats: next, lots: lotsRef.current }, { ttlMs: CACHE_TTL_MS });
    }
  }, [liveSummary, effectiveMovers]);

  return stats;
}
