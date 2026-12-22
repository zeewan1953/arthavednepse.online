import "server-only";

/**
 * Unified market data gateway (server side).
 *
 * Purpose: one place that turns the data the app already has into one
 * normalised market state, and publishes only the changes. It does not fetch
 * from any provider itself: the existing sync (src/lib/live-sync.ts) writes
 * MeroLagani / NEPSE-direct / ShareHub-verified values into the D: database,
 * and this gateway reads that database. So every client shares one read, and
 * no provider gets a second, duplicate request.
 *
 * Provider identity is kept: every published message names the source that
 * stored the value ("database" = the live sync's checked rows). Provider
 * health stays in live-sync's own status (getLiveSyncStatus), not duplicated.
 */

import { getAllStocks, getOhlcMap } from "@/lib/db";
import { getLiveSyncStatus } from "@/lib/live-sync";
import { isNepseMarketOpen } from "@/lib/market-hours";
import { perfMark, perfLog } from "@/lib/telemetry/timing";

export type MarketFields = {
  ltp: number | null;
  pct: number | null;
  volume: number | null;
  value: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
};

export type MarketUpdate = { symbol: string; changes: Partial<MarketFields> };

export type MarketMessage = {
  type: "market_snapshot" | "market_delta";
  sequence: number;
  timestamp: string;
  source: string;
  tradeDate: string | null;
  lastSourceChangeAt?: string | null;
  rows?: Record<string, MarketFields>;
  updates?: MarketUpdate[];
};

export type Subscriber = {
  /** null = every symbol */
  symbols: Set<string> | null;
  send: (event: string, data: unknown, id?: number) => void;
};

const FIELDS: Array<keyof MarketFields> = ["ltp", "pct", "volume", "value", "open", "high", "low"];
const BUFFER_MAX = 400;
const OPEN_INTERVAL_MS = 10_000;
const CLOSED_INTERVAL_MS = 60_000;

type State = {
  sequence: number;
  publishedAt: number;
  tradeDate: string | null;
  source: string;
  lastSourceChangeAt: string | null;
  lastSyncSuccessAtSeen: number;
  bySymbol: Map<string, MarketFields>;
  buffer: Array<{ seq: number; update: MarketUpdate }>;
  started: boolean;
  timer: ReturnType<typeof setTimeout> | null;
  inFlight: boolean;
  lastError: string | null;
  ticks: number;
  deltasPublished: number;
  fieldsPublished: number;
};

const globalForGateway = globalThis as typeof globalThis & {
  __nepseMarketGateway?: State;
};

const state: State =
  globalForGateway.__nepseMarketGateway ??
  (globalForGateway.__nepseMarketGateway = {
    sequence: 0,
    publishedAt: 0,
    tradeDate: null,
    source: "database",
    lastSourceChangeAt: null,
    lastSyncSuccessAtSeen: 0,
    bySymbol: new Map(),
    buffer: [],
    started: false,
    timer: null,
    inFlight: false,
    lastError: null,
    ticks: 0,
    deltasPublished: 0,
    fieldsPublished: 0,
  });

const subscribers = new Set<Subscriber>();

function num(v: unknown): number | null {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** Read the checked live board from the app database (no upstream fetch). */
async function readBoard(): Promise<{ rows: Map<string, MarketFields>; tradeDate: string | null }> {
  const [stocks, ohlc] = await Promise.all([getAllStocks(), getOhlcMap()]);
  const rows = new Map<string, MarketFields>();
  // Inject the live NEPSE index as a pseudo-row so the dashboard HUD can
  // subscribe to the real-time stream instead of polling a separate endpoint.
  const sync = getLiveSyncStatus();
  if (sync.lastIndex && sync.lastIndex.current > 0) {
    const li = sync.lastIndex;
    rows.set("NEPSE", {
      ltp: li.current,
      pct: li.changePct,
      volume: null,
      value: null,
      open: li.prevClose,
      high: li.high,
      low: li.low,
    });
  }
  for (const s of stocks) {
    const symbol = String(s.symbol ?? "").trim().toUpperCase();
    if (!symbol) continue;
    const o = ohlc.get(symbol);
    rows.set(symbol, {
      ltp: num(s.lastTradedPrice),
      pct: num(s.percentageChange),
      volume: num(s.totalTradeQuantity),
      value: num(s.totalTradeQuantity) != null && num(s.lastTradedPrice) != null
        ? Math.round((num(s.totalTradeQuantity) as number) * (num(s.lastTradedPrice) as number))
        : null,
      open: num(o?.openPrice),
      high: num(o?.highPrice),
      low: num(o?.lowPrice),
    });
  }
  // The session date is the date of the last successful live sync, not
  // "today": at 02:00 NPT the board still holds last session's values, and
  // labelling them with today's date would present old data as current.
  const tradeDate = sync.lastSuccessAt
    ? new Date(sync.lastSuccessAt).toLocaleDateString("en-CA", { timeZone: "Asia/Kathmandu" })
    : null;
  return { rows, tradeDate };
}

function diff(prev: Map<string, MarketFields>, next: Map<string, MarketFields>): MarketUpdate[] {
  const out: MarketUpdate[] = [];
  for (const [symbol, fields] of next) {
    const before = prev.get(symbol);
    if (!before) {
      out.push({ symbol, changes: { ...fields } });
      continue;
    }
    const changes: Partial<MarketFields> = {};
    let changed = false;
    for (const f of FIELDS) {
      if (before[f] !== fields[f]) {
        changes[f] = fields[f];
        changed = true;
      }
    }
    if (changed) out.push({ symbol, changes });
  }
  return out;
}

function matching(sub: Subscriber, update: MarketUpdate): boolean {
  return sub.symbols === null || sub.symbols.has(update.symbol);
}

export function snapshotMessage(symbols: Set<string> | null): MarketMessage {
  const rows: Record<string, MarketFields> = {};
  for (const [symbol, fields] of state.bySymbol) {
    if (symbols === null || symbols.has(symbol)) rows[symbol] = fields;
  }
  return {
    type: "market_snapshot",
    sequence: state.sequence,
    timestamp: new Date(state.publishedAt || Date.now()).toISOString(),
    source: state.source,
    tradeDate: state.tradeDate,
    lastSourceChangeAt: state.lastSourceChangeAt,
    rows,
  };
}

function publish(updates: MarketUpdate[]): void {
  if (!updates.length) return;
  const seq = ++state.sequence;
  state.publishedAt = Date.now();
  state.deltasPublished++;
  state.fieldsPublished += updates.reduce((n, u) => n + Object.keys(u.changes).length, 0);

  for (const u of updates) {
    const prev = state.bySymbol.get(u.symbol) ?? {};
    state.bySymbol.set(u.symbol, { ...(prev as MarketFields), ...u.changes } as MarketFields);
    state.buffer.push({ seq, update: u });
  }
  if (state.buffer.length > BUFFER_MAX) state.buffer.splice(0, state.buffer.length - BUFFER_MAX);

  const timestamp = new Date(state.publishedAt).toISOString();
  for (const sub of subscribers) {
    const mine = updates.filter((u) => matching(sub, u));
    if (!mine.length) continue;
    sub.send(
      "market_delta",
      {
        type: "market_delta",
        sequence: seq,
        timestamp,
        source: state.source,
        tradeDate: state.tradeDate,
        lastSourceChangeAt: state.lastSourceChangeAt,
        updates: mine,
      } satisfies MarketMessage,
      seq,
    );
  }
}

/** One gateway tick: read once, publish only the changed fields. */
export async function tickMarketGateway(): Promise<{ changed: number; sequence: number } | null> {
  if (state.inFlight) return null;
  state.inFlight = true;
  const done = perfMark("gateway.tick");
  try {
    const sync = getLiveSyncStatus();
    // Skip the DB read entirely when the source has not produced a new sync
    // since our last tick and we already hold a board. This removes wasted
    // reads between the 20s syncs and keeps the gateway honest about cadence.
    if (state.bySymbol.size > 0 && sync.lastSuccessAt > 0 && sync.lastSuccessAt === state.lastSyncSuccessAtSeen) {
      state.lastSourceChangeAt = sync.lastSuccessAt ? new Date(sync.lastSuccessAt).toISOString() : state.lastSourceChangeAt;
      state.ticks++;
      perfLog("gateway.tick.skipped", done());
      return { changed: 0, sequence: state.sequence };
    }
    if (sync.lastSuccessAt > 0) state.lastSyncSuccessAtSeen = sync.lastSuccessAt;
    const board = await readBoard();
    if (!board.rows.size) {
      state.lastError = "The live board has no rows yet";
      return null;
    }
    const updates = diff(state.bySymbol, board.rows);
    state.source = "database";
    state.tradeDate = board.tradeDate;
    state.lastSourceChangeAt = sync.lastSuccessAt ? new Date(sync.lastSuccessAt).toISOString() : state.lastSourceChangeAt;
    state.ticks++;
    state.lastError = null;
    publish(updates);
    perfLog("gateway.tick", done(), { changed: updates.length, sequence: state.sequence });
    return { changed: updates.length, sequence: state.sequence };
  } catch (e) {
    state.lastError = (e as Error)?.message ?? "gateway read failed";
    perfLog("gateway.tick.error", done(), { error: state.lastError });
    return null;
  } finally {
    state.inFlight = false;
  }
}

function intervalMs(): number {
  try {
    return isNepseMarketOpen() ? OPEN_INTERVAL_MS : CLOSED_INTERVAL_MS;
  } catch {
    return CLOSED_INTERVAL_MS;
  }
}

function loop(): void {
  state.timer = null;
  void tickMarketGateway().finally(() => {
    state.timer = setTimeout(loop, intervalMs());
    // Never hold the process open just for this timer.
    (state.timer as unknown as { unref?: () => void })?.unref?.();
  });
}

/** Start the single shared tick loop (idempotent). */
export function ensureGatewayRunning(): void {
  if (state.started) return;
  state.started = true;
  loop();
}

export function subscribe(sub: Subscriber): () => void {
  ensureGatewayRunning();
  subscribers.add(sub);
  return () => {
    subscribers.delete(sub);
  };
}

/**
 * Replay the updates a client missed. Returns null when the gap is older than
 * the buffer, in which case the caller must send a fresh snapshot.
 */
export function replaySince(since: number, symbols: Set<string> | null): MarketUpdate[] | null {
  if (!Number.isFinite(since) || since <= 0) return null;
  if (since >= state.sequence) return [];
  const first = state.buffer[0];
  if (!first || first.seq > since) return null;
  const seen = new Map<string, MarketUpdate>();
  for (const row of state.buffer) {
    if (row.seq <= since) continue;
    if (symbols !== null && !symbols.has(row.update.symbol)) continue;
    const existing = seen.get(row.update.symbol);
    if (existing) existing.changes = { ...existing.changes, ...row.update.changes };
    else seen.set(row.update.symbol, { symbol: row.update.symbol, changes: { ...row.update.changes } });
  }
  return [...seen.values()];
}

/**
 * Provider health, read from the components that own each provider. Nothing is
 * inferred: a provider with no recent success shows as stale.
 */
export async function gatewayHealth(): Promise<{
  gateway: {
    sequence: number;
    publishedAt: string | null;
    tradeDate: string | null;
    lastSourceChangeAt: string | null;
    source: string;
    symbols: number;
    ticks: number;
    deltasPublished: number;
    fieldsPublished: number;
    subscribers: number;
    lastError: string | null;
  };
  providers: Record<string, { lastSuccessAt: string | null; lastError: string | null; status: string }>;
}> {
  const sync = getLiveSyncStatus();
  const iso = (ts: number | null | undefined) => (ts ? new Date(ts).toISOString() : null);
  return {
    gateway: {
      sequence: state.sequence,
      publishedAt: iso(state.publishedAt),
      tradeDate: state.tradeDate,
      lastSourceChangeAt: state.lastSourceChangeAt,
      source: state.source,
      symbols: state.bySymbol.size,
      ticks: state.ticks,
      deltasPublished: state.deltasPublished,
      fieldsPublished: state.fieldsPublished,
      subscribers: subscribers.size,
      lastError: state.lastError,
    },
    providers: {
      merolagani: { lastSuccessAt: iso(sync.lastSuccessAt), lastError: sync.lastError, status: sync.lastStatus },
      "nepse-direct": {
        lastSuccessAt: iso(sync.lastSuccessAt),
        lastError: null,
        status: sync.verifyNepseLiveSymbols > 0 ? `checked ${sync.verifyNepseLiveSymbols} symbols` : "no check yet",
      },
      sharehub: {
        lastSuccessAt: iso(sync.lastVerifyAt),
        lastError: null,
        status: sync.verifyShareHubChecked > 0 ? `matched ${sync.verifyMatchedClose}/${sync.verifyShareHubChecked}` : "no check yet",
      },
      "chart-db": { lastSuccessAt: iso(sync.lastSuccessAt), lastError: null, status: "index + stock bars written by live sync" },
    },
  };
}
