import { fetchMeroLaganiSummary, type MeroMarketSummary, type MeroStock } from "@/lib/merolagani";
import type {
  AtharvStockQuote,
  AtharvIndexQuote,
  AtharvSource,
} from "./types";

const now = () => Date.now();

export function normalizeMeroStock(s: MeroStock, source: AtharvSource = "merolagani"): AtharvStockQuote {
  const close = typeof s.lp === "number" ? s.lp : undefined;
  const change = typeof s.c === "number" ? s.c : undefined;
  const previousClose =
    typeof close === "number" && typeof change === "number" ? close - change : undefined;
  const changePct =
    typeof change === "number" && typeof previousClose === "number" && previousClose !== 0
      ? (change / previousClose) * 100
      : undefined;
  return {
    symbol: s.s,
    close,
    change,
    changePct,
    previousClose,
    volume: typeof s.q === "number" ? s.q : undefined,
    source,
    timestamp: now(),
  };
}

export function ingestFromMeroLagani(summary: MeroMarketSummary | null): {
  stocks: AtharvStockQuote[];
  indices: AtharvIndexQuote[];
} {
  if (!summary?.stock?.detail?.length) return { stocks: [], indices: [] };
  const stocks = summary.stock.detail.map((s) => normalizeMeroStock(s));
  return { stocks, indices: [] }; // NEPSE index not provided by this source
}

// Normalize a nepse-summary-shaped object (best-effort, only fields present).
export type NepseSummaryLike = {
  nepseIndex?: number;
  change?: number;
  changePct?: number;
  previousClose?: number;
  dayHigh?: number;
  dayLow?: number;
  totalVolume?: number;
  totalValue?: number;
};

export function ingestNepseSummary(s: NepseSummaryLike | null): AtharvIndexQuote | null {
  if (!s || typeof s.nepseIndex !== "number") return null;
  return {
    name: "NEPSE Index",
    close: s.nepseIndex,
    change: s.change,
    changePct: s.changePct,
    high: s.dayHigh,
    low: s.dayLow,
    volume: s.totalVolume,
    source: "nepse",
    timestamp: now(),
  };
}

// Safe fetcher: uses real sources only; returns nulls for unavailable data.
export async function fetchAtharvMarketData(): Promise<{
  stocks: AtharvStockQuote[];
  index: AtharvIndexQuote | null;
  source: AtharvSource;
}> {
  const mero = await fetchMeroLaganiSummary().catch(() => null);
  const { stocks } = ingestFromMeroLagani(mero);
  return { stocks, index: null, source: mero ? "merolagani" : "unknown" };
}
