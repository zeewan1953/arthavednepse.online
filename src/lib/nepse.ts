import "server-only";
import { Nepse } from "@rumess/nepse-api";
import type { SecurityPriceVolumeHistory, LiveMarketData } from "@rumess/nepse-api";

// Single long-lived client so the auth token / dummy-id state is reused across
// requests instead of re-negotiating on every API call.
declare global {
  // eslint-disable-next-line no-var
  var __nepseClient: Nepse | undefined;
}

export function getNepse(): Nepse {
  if (!globalThis.__nepseClient) {
    globalThis.__nepseClient = new Nepse();
  }
  return globalThis.__nepseClient;
}

// Wrap NEPSE calls with better error messages for network failures
// Added 8-second timeout so fallback data kicks in quickly when NEPSE is unreachable
export async function safeNepseCall<T>(fn: () => Promise<T>, context = "NEPSE API"): Promise<T> {
  const timeoutMs = 8000;
  try {
    const result = await Promise.race([
      fn(),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error(`Timeout: ${context} took more than ${timeoutMs / 1000}s to respond`)), timeoutMs)
      ),
    ]);
    return result;
  } catch (e) {
    const err = e as Error;
    if (err.message?.includes("ENOTFOUND") || err.message?.includes("getaddrinfo")) {
      throw new Error(`Network error: Cannot reach nepalstock.com.np. Check your internet connection or try again later.`);
    }
    if (err.message?.includes("ETIMEDOUT") || err.message?.includes("timeout") || err.message?.includes("Timeout")) {
      throw new Error(`Timeout: ${context} took too long to respond. NEPSE server may be slow or down.`);
    }
    throw err;
  }
}

export type DailyTradeStat = {
  securityId: string | number;
  securityName: string;
  symbol: string;
  indexId: number;
  totalTradeQuantity: number;
  lastTradedPrice: number;
  percentageChange: number;
  previousClose: number;
  closePrice: number;
};

// Last session's daily trade stats for every traded security. This GET endpoint
// keeps working after the market closes (unlike the live feed), so it provides
// the "last traded" values when the market is shut.
export async function getDailyTradeStats(): Promise<DailyTradeStat[]> {
  return safeNepseCall(
    () => getNepse().requestGETAPI<DailyTradeStat[]>("/api/nots/securityDailyTradeStat/58"),
    "Daily trade stats",
  );
}

// Resolve a symbol to its NEPSE security id, trying the keymap first and then
// the live/daily-stats feeds (some traded symbols are missing from the
// "nonDelisted" security list the keymap is built from).
export async function resolveSecurityId(symbol: string): Promise<number | null> {
  const nepse = getNepse();
  const km = await safeNepseCall(() => nepse.getSecuritySymbolIdKeymap(), "Security keymap").catch(() => null);
  const fromKm = km?.get(symbol);
  if (fromKm) return Number(fromKm);

  const stats = await getDailyTradeStats().catch(() => []);
  const st = stats.find((s) => s.symbol === symbol);
  if (st?.securityId) return Number(st.securityId);

  const live = await safeNepseCall(() => nepse.getLiveMarket(), "Live market").catch(() => [] as LiveMarketData[]);
  const lv = live.find((s: LiveMarketData) => s.symbol === symbol);
  if (lv?.securityId) return Number(lv.securityId);

  return null;
}

// Long daily history by security id (the wrapper only returns the first 10-row
// page, and only resolves symbols present in the keymap).
export async function getPriceHistoryById(
  id: number,
  size = 300,
): Promise<SecurityPriceVolumeHistory> {
  return safeNepseCall(
    () => getNepse().requestGETAPI<SecurityPriceVolumeHistory>(
      `/api/nots/market/security/price/${id}?size=${size}&page=0`,
    ),
    `Price history ${id}`,
  );
}

// Security details (profile + day stats) by security id.
export async function getSecurityDetailsById(id: number): Promise<unknown> {
  const nepse = getNepse();
  const payloadId = await safeNepseCall(() => nepse.getPOSTPayloadIDForScrips(), "Scrip payload");
  return safeNepseCall(() => nepse.requestPOSTAPI(`/api/nots/security/${id}`, { id: payloadId }), `Security details ${id}`);
}

export async function getPriceHistory(
  symbol: string,
  size = 300,
): Promise<SecurityPriceVolumeHistory> {
  const id = await resolveSecurityId(symbol);
  if (!id) throw new Error(`Security ${symbol} not found`);
  return getPriceHistoryById(id, size);
}

// Tiny in-memory cache to avoid hammering the upstream NEPSE site. Live data is
// cached briefly; reference data (company list) for longer.
//
// Stale-while-revalidate: once a value exists it is served instantly, even
// past its TTL, while a background refresh replaces it. Concurrent callers
// share one in-flight load, so a cold start never fires duplicate upstream
// requests. A failed refresh keeps the last good value.
type CacheEntry = { value: unknown; expires: number; promise?: Promise<unknown> };
const cache = new Map<string, CacheEntry>();

export async function cached<T>(
  key: string,
  ttlMs: number,
  loader: () => Promise<T>,
): Promise<T> {
  const now = Date.now();
  const hit = cache.get(key);
  if (hit) {
    if (hit.expires > now && hit.value !== undefined) return hit.value as T;
    // First load still in flight: the placeholder entry holds no value yet, so
    // wait for the shared promise instead of handing back `undefined`.
    if (hit.value === undefined && hit.promise) return hit.promise as Promise<T>;
    // Stale: serve now, refresh in the background (one flight only).
    if (!hit.promise) {
      hit.promise = loader()
        .then((value) => {
          cache.set(key, { value, expires: Date.now() + ttlMs });
          return value;
        })
        .catch(() => hit.value)
        .finally(() => {
          const cur = cache.get(key);
          if (cur) cur.promise = undefined;
        });
    }
    return hit.value as T;
  }
  const entry: CacheEntry = {
    value: undefined,
    expires: 0,
    promise: loader()
      .then((value) => {
        cache.set(key, { value, expires: Date.now() + ttlMs });
        return value;
      })
      .catch((e) => {
        if (cache.get(key) === entry) cache.delete(key);
        throw e;
      }),
  };
  cache.set(key, entry);
  return entry.promise as Promise<T>;
}
