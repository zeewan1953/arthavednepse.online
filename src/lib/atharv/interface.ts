import { atharvContext } from "./core";
import { getMarketSession, getNPTNow } from "@/lib/market-hours";
import type { AtharvMarketSnapshot, AtharvStockQuote, AtharvIndexQuote } from "./types";

// Read-only consumers (Mercury, Venus, ...) use these helpers.
// They never mutate Atharv state.

export function getLatestSnapshot(): AtharvMarketSnapshot | null {
  return atharvContext.get();
}

export function getStock(symbol: string): AtharvStockQuote | undefined {
  const snap = atharvContext.get();
  return snap?.stocks?.find((s) => s.symbol.toUpperCase() === symbol.toUpperCase());
}

export function getIndex(name: string): AtharvIndexQuote | undefined {
  const snap = atharvContext.get();
  if (snap?.nepse?.name === name) return snap.nepse;
  return snap?.subIndices?.find((i) => i.name === name);
}

export function isDataFresh(maxAgeMs = 5 * 60 * 1000): boolean {
  const snap = atharvContext.get();
  if (!snap) return false;
  const session = getMarketSession(getNPTNow());
  // Market closed: last session data is considered fresh (not stale).
  if (session === "closed") return true;
  return Date.now() - snap.generatedAt <= maxAgeMs && !snap.quality.stale;
}

export function getDataStatus(): "DATA FRESH" | "LAST SESSION DATA" | "STALE DATA" | "DATA UNAVAILABLE" {
  const snap = atharvContext.get();
  if (!snap) return "DATA UNAVAILABLE";
  const session = getMarketSession(getNPTNow());
  if (session === "closed") return "LAST SESSION DATA";
  const maxAgeMs = 5 * 60 * 1000;
  if (Date.now() - snap.generatedAt <= maxAgeMs && !snap.quality.stale) return "DATA FRESH";
  return "STALE DATA";
}

export function getQuality() {
  return atharvContext.get()?.quality ?? null;
}

// Ensure Atharv data is loaded in this process (serverless isolation).
export async function ensureAtharvData(): Promise<AtharvMarketSnapshot | null> {
  let snap = atharvContext.get();
  if (snap && isDataFresh()) return snap;
  try {
    const { fetchAtharvMarketData } = await import("./ingestion");
    const { buildSnapshot } = await import("./core");
    const data = await fetchAtharvMarketData().catch(() => null);
    if (data?.stocks?.length) {
      const s = buildSnapshot(data.stocks, [], data.index ?? undefined);
      atharvContext.set(s);
      snap = s;
      // Persist best-effort
      try {
        const { execute } = await import("@/lib/db");
        await execute(
          `INSERT INTO atharv_market_snapshot(generatedAt, nepseClose, nepseChange, nepseChangePct, stockCount, indexCount, qualityJson, warnings, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [s.generatedAt, data.index?.close ?? null, data.index?.change ?? null, data.index?.changePct ?? null, data.stocks.length, data.index ? 1 : 0, JSON.stringify(s.quality), JSON.stringify(s.warnings), data.stocks.length > 0 ? "merolagani" : "unknown"],
        );
      } catch { /* ignore */ }
    }
  } catch { /* ignore */ }
  return atharvContext.get();
}
