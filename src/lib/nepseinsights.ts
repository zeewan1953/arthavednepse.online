// NepseInsights data client for live market data
// Sources:
//   https://live.nepseinsights.com/live_v2/price_live.json   (live tick OHLCV)
//   https://data.nepseinsights.com/cache/price_log.json       (52-week stats, S/R)
//
// price_live.json shape: { snapTs, symbols: { SYM: "ltp|prevClose|open|high|low|volume|turnover|transactions|lastUpdated" } }
// price_log.json shape:  { SYM: { 7_day, 30_day, ..., 52_week_H, 52_week_L, 30D_avg_vol, capital, r1, rv1, ... } }

const LIVE_URL = "https://live.nepseinsights.com/live_v2/price_live.json";
const LOG_URL = "https://data.nepseinsights.com/cache/price_log.json";

export type NepseInsightsLive = {
  symbol: string;
  ltp: number;
  prevClose: number;
  open: number;
  high: number;
  low: number;
  volume: number;
  turnover: number;
  transactions: number;
  lastUpdated: string;
  snapTs: string;
};

export type NepseInsightsLog = {
  symbol: string;
  d7: number | null;
  d30: number | null;
  d90: number | null;
  d180: number | null;
  d365: number | null;
  week52High: number | null;
  week52Low: number | null;
  avgVol30d: number | null;
  capital: number | null;
  r1: number | null; rv1: number | null;
  r2: number | null; rv2: number | null;
  r3: number | null; rv3: number | null;
  s1: number | null; sv1: number | null;
  s2: number | null; sv2: number | null;
  s3: number | null; sv3: number | null;
  allTimeHigh: number | null;
  allTimeLow: number | null;
};

export type NepseInsightsCombined = NepseInsightsLive & { log: NepseInsightsLog | null };

function num(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function parseLiveSymbol(sym: string, raw: string, snapTs: string): NepseInsightsLive | null {
  const parts = String(raw).split("|");
  if (parts.length < 5) return null;
  const ltp = num(parts[0]);
  if (ltp === null) return null;
  return {
    symbol: sym,
    ltp,
    prevClose: num(parts[1]) ?? 0,
    open: num(parts[2]) ?? ltp,
    high: num(parts[3]) ?? ltp,
    low: num(parts[4]) ?? ltp,
    volume: num(parts[5]) ?? 0,
    turnover: num(parts[6]) ?? 0,
    transactions: num(parts[7]) ?? 0,
    lastUpdated: parts[8] ?? "",
    snapTs,
  };
}

function parseLog(sym: string, raw: Record<string, unknown>): NepseInsightsLog {
  return {
    symbol: sym,
    d7: num(raw["7_day"]),
    d30: num(raw["30_day"]),
    d90: num(raw["90_day"]),
    d180: num(raw["180_day"]),
    d365: num(raw["365_day"]),
    week52High: num(raw["52_week_H"]),
    week52Low: num(raw["52_week_L"]),
    avgVol30d: num(raw["30D_avg_vol"]),
    capital: num(raw["capital"]),
    r1: num(raw["r1"]), rv1: num(raw["rv1"]),
    r2: num(raw["r2"]), rv2: num(raw["rv2"]),
    r3: num(raw["r3"]), rv3: num(raw["rv3"]),
    s1: num(raw["s1"]), sv1: num(raw["sv1"]),
    s2: num(raw["s2"]), sv2: num(raw["sv2"]),
    s3: num(raw["s3"]), sv3: num(raw["sv3"]),
    allTimeHigh: num(raw["all_t_high"]),
    allTimeLow: num(raw["all_t_low"]),
  };
}

type Cache = { value: NepseInsightsCombined[] | null; expires: number; promise?: Promise<NepseInsightsCombined[] | null> };
declare global {
  // eslint-disable-next-line no-var
  var __nepseInsightsCache: Cache | undefined;
}
function cache(): Cache {
  if (!globalThis.__nepseInsightsCache) globalThis.__nepseInsightsCache = { value: null, expires: 0 };
  return globalThis.__nepseInsightsCache;
}

async function fetchUncached(): Promise<NepseInsightsCombined[] | null> {
  try {
    const [liveRes, logRes] = await Promise.all([
      fetch(LIVE_URL, { signal: AbortSignal.timeout(15000), headers: { "Accept": "application/json", "User-Agent": "Mozilla/5.0" } }),
      fetch(LOG_URL, { signal: AbortSignal.timeout(15000), headers: { "Accept": "application/json", "User-Agent": "Mozilla/5.0" } }),
    ]);
    if (!liveRes.ok) return null;
    const liveJson = await liveRes.json();
    const snapTs = String(liveJson?.snapTs ?? "");
    const symbols = liveJson?.symbols ?? {};
    const logJson = logRes.ok ? await logRes.json() : {};
    const out: NepseInsightsCombined[] = [];
    for (const sym of Object.keys(symbols)) {
      const parsed = parseLiveSymbol(sym, symbols[sym], snapTs);
      if (!parsed) continue;
      const logRaw = logJson?.[sym];
      const log = logRaw && typeof logRaw === "object" ? parseLog(sym, logRaw as Record<string, unknown>) : null;
      out.push({ ...parsed, log });
    }
    return out.length > 50 ? out : null;
  } catch {
    return null;
  }
}

export async function fetchNepseInsights(): Promise<NepseInsightsCombined[] | null> {
  const c = cache();
  const now = Date.now();
  if (c.value && c.expires > now) return c.value;
  if (c.promise) return c.promise;
  const p = fetchUncached()
    .then((value) => {
      if (value) {
        c.value = value;
        c.expires = Date.now() + 5_000;
      }
      return value;
    })
    .finally(() => {
      if (c.promise === p) c.promise = undefined;
    });
  c.promise = p;
  return p;
}

export function nepseInsightsToLiveRows(data: NepseInsightsCombined[]): Array<{
  symbol: string;
  ltp: number;
  open: number;
  high: number;
  low: number;
  volume: number;
  turnover: number;
  transactions: number;
  prevClose: number;
  changePct: number;
}> {
  return data.map((d) => {
    const changePct = d.prevClose > 0 ? ((d.ltp - d.prevClose) / d.prevClose) * 100 : 0;
    return {
      symbol: d.symbol,
      ltp: d.ltp,
      open: d.open,
      high: d.high,
      low: d.low,
      volume: d.volume,
      turnover: d.turnover,
      transactions: d.transactions,
      prevClose: d.prevClose,
      changePct,
    };
  });
}

export type NepseInsightsTotals = {
  count: number;
  volume: number;      // total share volume
  turnover: number;    // total turnover value
  transactions: number;
  snapTs: string;
};

/** Sum of every stock's share volume / turnover for the latest snapshot. */
export function nepseInsightsTotals(data: NepseInsightsCombined[]): NepseInsightsTotals {
  let volume = 0;
  let turnover = 0;
  let transactions = 0;
  for (const d of data) {
    if (Number.isFinite(d.volume) && d.volume > 0) volume += d.volume;
    if (Number.isFinite(d.turnover) && d.turnover > 0) turnover += d.turnover;
    if (Number.isFinite(d.transactions) && d.transactions > 0) transactions += d.transactions;
  }
  return { count: data.length, volume, turnover, transactions, snapTs: data[0]?.snapTs ?? "" };
}

/** Rows in the shape the live-board failover helpers expect. */
export function nepseInsightsToBoardRows(data: NepseInsightsCombined[]): Array<{
  symbol: string;
  ltp: number;
  quantity: number;
  open: number;
  high: number;
  low: number;
  prevClose: number;
  averagePrice: number;
  pctChange: number;
}> {
  return data
    .filter((d) => d.ltp > 0)
    .map((d) => ({
      symbol: d.symbol,
      ltp: d.ltp,
      quantity: d.volume,
      open: d.open,
      high: d.high,
      low: d.low,
      prevClose: d.prevClose,
      averagePrice: d.volume > 0 ? d.turnover / d.volume : 0,
      pctChange: d.prevClose > 0 ? ((d.ltp - d.prevClose) / d.prevClose) * 100 : 0,
    }));
}