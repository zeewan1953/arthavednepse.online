"use client";
import { createContext, useContext, useEffect, useRef, useState } from "react";

export type LiveSummary = {
  nepseIndex?: number;
  change?: number;
  changePct?: number;
  trend?: string;
  rsi?: number | null;
  macd?: { histogram?: number } | null;
  atr?: number | null;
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
};

type Ctx = {
  summary: LiveSummary | null;
  ok: boolean;
  lastUpdated: number | null;
};

const LiveMarketContext = createContext<Ctx>({ summary: null, ok: false, lastUpdated: null });

export function LiveMarketProvider({ children }: { children: React.ReactNode }) {
  const [summary, setSummary] = useState<LiveSummary | null>(null);
  const [ok, setOk] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);

  useEffect(() => {
    let alive = true;
    const ctrl = new AbortController();
    const load = async () => {
      try {
        const r = await fetch("/api/nepse-summary", { signal: ctrl.signal, cache: "no-store" });
        if (r.ok && alive) {
          setSummary((await r.json()) as LiveSummary);
          setOk(true);
          setLastUpdated(Date.now());
        } else if (alive) {
          setOk(false);
        }
      } catch {
        if (alive) setOk(false);
      }
    };
    void load();
    const id = window.setInterval(load, 10000);
    const onVis = () => { if (document.visibilityState === "visible") void load(); };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      alive = false;
      ctrl.abort();
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  return (
    <LiveMarketContext.Provider value={{ summary, ok, lastUpdated }}>
      {children}
    </LiveMarketContext.Provider>
  );
}

export function useLiveSummary() {
  return useContext(LiveMarketContext);
}
