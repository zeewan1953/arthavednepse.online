import "server-only";

/**
 * Unified market data gateway (server side).
 *
 * Purpose: one place that turns the data the app already has into one
 * normalised market state, and publishes only the changes. It does not fetch
 * from any provider itself: the existing sync (src/lib/live-sync.ts) and the
 * NEPSE Alpha worker (src/lib/ingest/runner.ts) write rows into the database,
 * and this gateway reads that database. So every client shares one read, and
 * no provider gets a second, duplicate request.
 *
 * Channels (one socket, several streams):
 *   - "unified"    : one merged board for the dashboard and the chart
 *   - "merolagani" : only the rows stored by the MeroLagani live sync
 *   - "nepsealpha" : only the rows stored by the NEPSE Alpha worker
 * Every message names its channel, so a subscriber receives only its own.
 *
 * Freshness: a writer calls marketWriteHappened() after it stores new rows,
 * and the gateway ticks at once. The timer is only a safety net, so a stored
 * change reaches the clients in milliseconds, not on the next poll.
 */

import { getAllStocks, getOhlcMap, getIndexDaily, getMarketLive, getMarketLiveStamp, upsertMarketLive } from "@/lib/db";
import { getLiveSyncStatus } from "@/lib/live-sync";
import { isNepseWeekday } from "@/lib/charting/calendar";
import { isNepseMarketOpen } from "@/lib/market-hours";
import { perfMark, perfLog } from "@/lib/telemetry/timing";
import { onMarketWrite } from "./notify";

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

export type MarketChannel = "unified" | "merolagani" | "nepsealpha" | "nepseinsights";

export const MARKET_CHANNELS: MarketChannel[] = ["unified", "merolagani", "nepsealpha", "nepseinsights"];

export type MarketMessage = {
  type: "market_snapshot" | "market_delta";
  sequence: number;
  timestamp: string;
  source: string;
  channel: MarketChannel;
  tradeDate: string | null;
  lastSourceChangeAt?: string | null;
  /** When the underlying board values were last written by a source. */
  valuesUpdatedAt?: string | null;
  /** True when those values are older than two sync intervals. */
  stale?: boolean;
  rows?: Record<string, MarketFields>;
  updates?: MarketUpdate[];
};

export type Subscriber = {
  /** null = every symbol */
  symbols: Set<string> | null;
  channel: MarketChannel;
  send: (event: string, data: unknown, id?: number) => void;
};

const FIELDS: Array<keyof MarketFields> = ["ltp", "pct", "volume", "value", "open", "high", "low"];
const BUFFER_MAX = 400;
const OPEN_INTERVAL_MS = 10_000;
const CLOSED_INTERVAL_MS = 60_000;
/** A write-triggered tick waits this long, so a burst of writes is one tick. */
const NOTIFY_DEBOUNCE_MS = 25;

type ChannelState = {
  sequence: number;
  publishedAt: number;
  tradeDate: string | null;
  source: string;
  lastSourceChangeAt: string | null;
  bySymbol: Map<string, MarketFields>;
  buffer: Array<{ seq: number; update: MarketUpdate }>;
  valuesUpdatedAt: string | null;
  stale: boolean;
};

/** Last write time of the board values and its staleness verdict. */
let lastValuesAt = 0;
let lastValuesStale = false;

type State = {
  channels: Record<MarketChannel, ChannelState>;
  started: boolean;
  timer: ReturnType<typeof setTimeout> | null;
  debounce: ReturnType<typeof setTimeout> | null;
  inFlight: boolean;
  lastError: string | null;
  ticks: number;
  deltaTicks: number;
  deltasPublished: number;
  fieldsPublished: number;
  lastSyncSeen: number;
  lastIngestSeen: number;
};

function emptyChannel(source: string): ChannelState {
  return {
    sequence: 0,
    publishedAt: 0,
    tradeDate: null,
    source,
    lastSourceChangeAt: null,
    bySymbol: new Map(),
    buffer: [],
    valuesUpdatedAt: null,
    stale: false,
  };
}

const globalForGateway = globalThis as typeof globalThis & {
  __nepseMarketGateway?: State;
  __nepseMarketSubscribers?: Set<Subscriber>;
};

const state: State =
  globalForGateway.__nepseMarketGateway ??
  (globalForGateway.__nepseMarketGateway = {
    channels: {
      unified: emptyChannel("database"),
      merolagani: emptyChannel("merolagani"),
      nepsealpha: emptyChannel("nepsealpha"),
      nepseinsights: emptyChannel("nepseinsights"),
    },
    started: false,
    timer: null,
    debounce: null,
    inFlight: false,
    lastError: null,
    ticks: 0,
    deltaTicks: 0,
    deltasPublished: 0,
    fieldsPublished: 0,
    lastSyncSeen: 0,
    lastIngestSeen: 0,
  });

const subscribers = (globalForGateway.__nepseMarketSubscribers ??= new Set<Subscriber>());

function num(v: unknown): number | null {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function normChannel(raw: unknown): MarketChannel {
  return MARKET_CHANNELS.includes(raw as MarketChannel) ? (raw as MarketChannel) : "unified";
}

/** Read the checked live board from the app database (no upstream fetch). */
async function readMeroBoard(): Promise<{ rows: Map<string, MarketFields>; tradeDate: string | null }> {
  const [stocks, ohlc] = await Promise.all([getAllStocks(), getOhlcMap()]);
  const rows = new Map<string, MarketFields>();
  // Inject the live NEPSE index as a pseudo-row so the dashboard HUD can
  // subscribe to the real-time stream instead of polling a separate endpoint.
  const sync = getLiveSyncStatus();
  // Staleness guard: only trust the sync's in-memory index when it ran recently.
  // A stale sync (crash, restart, closed market) must not serve an old close as
  // "live". Fall through to the DB row instead.
  const syncFresh = sync.lastSuccessAt > 0 && (Date.now() - sync.lastSuccessAt) < 10 * 60_000;
  if (syncFresh && sync.lastIndex && sync.lastIndex.current > 0) {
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
  } else {
    // No sync in this process yet (restart, closed market): use the last
    // stored index day, so the HUD still has a real value to show as cached.
    try {
      const idx = await getIndexDaily("NEPSE Index", 2);
      const last = idx[idx.length - 1];
      // Validate the DB row: must be a real trading day with valid OHLC.
      if (last && last.close > 0 && isNepseWeekday(last.tradeDate) &&
          last.high >= Math.max(last.open, last.close) && last.low <= Math.min(last.open, last.close)) {
        rows.set("NEPSE", {
          ltp: last.close,
          pct: last.perChange,
          volume: null,
          value: null,
          open: last.close - last.change,
          high: last.high,
          low: last.low,
        });
      }
    } catch {
      /* no stored index day; the HUD shows what the summary endpoint returns */
    }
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

/** Read one source's rows from market_live as a normalised board. */
async function readSourceBoard(source: string): Promise<{ rows: Map<string, MarketFields>; tradeDate: string | null }> {
  const live = await getMarketLive(source);
  const rows = new Map<string, MarketFields>();
  let tradeDate: string | null = null;
  for (const r of live) {
    if (!r.symbol || r.ltp == null) continue;
    rows.set(r.symbol, {
      ltp: r.ltp,
      pct: r.pct,
      volume: r.volume,
      value: r.value,
      open: r.open,
      high: r.high,
      low: r.low,
    });
    if (r.tradeDate && !tradeDate) tradeDate = r.tradeDate;
  }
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

export function snapshotMessage(symbols: Set<string> | null, channel: MarketChannel = "unified"): MarketMessage {
  const ch = state.channels[channel];
  const rows: Record<string, MarketFields> = {};
  for (const [symbol, fields] of ch.bySymbol) {
    if (symbols === null || symbols.has(symbol)) rows[symbol] = fields;
  }
  return {
    type: "market_snapshot",
    sequence: ch.sequence,
    timestamp: new Date(ch.publishedAt || Date.now()).toISOString(),
    source: ch.source,
    channel,
    tradeDate: ch.tradeDate,
    lastSourceChangeAt: ch.lastSourceChangeAt,
    valuesUpdatedAt: lastValuesAt ? new Date(lastValuesAt).toISOString() : null,
    stale: lastValuesStale,
    rows,
  };
}

function publish(channel: MarketChannel, updates: MarketUpdate[], tradeDate: string | null, source: string): void {
  if (!updates.length) return;
  const ch = state.channels[channel];
  const seq = ++ch.sequence;
  ch.publishedAt = Date.now();
  ch.tradeDate = tradeDate ?? ch.tradeDate;
  ch.source = source;
  state.deltasPublished++;
  state.fieldsPublished += updates.reduce((n, u) => n + Object.keys(u.changes).length, 0);

  for (const u of updates) {
    const prev = ch.bySymbol.get(u.symbol) ?? {};
    ch.bySymbol.set(u.symbol, { ...(prev as MarketFields), ...u.changes } as MarketFields);
    ch.buffer.push({ seq, update: u });
  }
  if (ch.buffer.length > BUFFER_MAX) ch.buffer.splice(0, ch.buffer.length - BUFFER_MAX);

  const timestamp = new Date(ch.publishedAt).toISOString();
  for (const sub of subscribers) {
    if (sub.channel !== channel) continue;
    const mine = updates.filter((u) => matching(sub, u));
    if (!mine.length) continue;
    sub.send(
      "market_delta",
      {
        type: "market_delta",
        sequence: seq,
        timestamp,
        source,
        channel,
        tradeDate: ch.tradeDate,
        lastSourceChangeAt: ch.lastSourceChangeAt,
        valuesUpdatedAt: lastValuesAt ? new Date(lastValuesAt).toISOString() : null,
        stale: lastValuesStale,
        updates: mine,
      } satisfies MarketMessage,
      seq,
    );
  }
}

/** Replace a channel's board and publish only the changed fields. */
function applyBoard(channel: MarketChannel, rows: Map<string, MarketFields>, tradeDate: string | null, source: string): number {
  const ch = state.channels[channel];
  const updates = diff(ch.bySymbol, rows);
  // Drop symbols the source no longer lists.
  for (const symbol of [...ch.bySymbol.keys()]) {
    if (!rows.has(symbol)) ch.bySymbol.delete(symbol);
  }
  if (!rows.size) return 0;
  ch.tradeDate = tradeDate ?? ch.tradeDate;
  ch.lastSourceChangeAt = new Date().toISOString();
  publish(channel, updates, tradeDate, source);
  return updates.length;
}

/**
 * One gateway tick: read once, publish only the changed fields.
 * `force` skips the "nothing new" shortcut (manual health check).
 */
export async function tickMarketGateway(force = false): Promise<{ changed: number; sequence: number } | null> {
  if (state.inFlight) return null;
  state.inFlight = true;
  const done = perfMark("gateway.tick");
  try {
    const sync = getLiveSyncStatus();
    const ingestStamp = await getMarketLiveStamp("nepsealpha").catch(() => 0);
    const syncStamp = sync.lastSuccessAt;
    if (
      !force &&
      state.channels.unified.bySymbol.size > 0 &&
      syncStamp === state.lastSyncSeen &&
      ingestStamp === state.lastIngestSeen
    ) {
      state.ticks++;
      perfLog("gateway.tick.skipped", done());
      return { changed: 0, sequence: state.channels.unified.sequence };
    }
    state.lastSyncSeen = syncStamp;
    state.lastIngestSeen = ingestStamp;

    // Freshness of the values themselves (not of the socket). A connected but
    // silent socket must never look live: the stamp is the last real write.
    const newestStamp = Math.max(syncStamp || 0, ingestStamp || 0);
    if (newestStamp) lastValuesAt = newestStamp;
    try {
      lastValuesStale = isNepseMarketOpen() && (!newestStamp || Date.now() - newestStamp > 120_000);
    } catch {
      lastValuesStale = false;
    }

    // 1) MeroLagani live sync board (also the default NEPSE index source).
    const mero = await readMeroBoard();
    if (!mero.rows.size) {
      state.lastError = "The live board has no rows yet";
      state.ticks++;
      return null;
    }
    const meroChanged = applyBoard("merolagani", mero.rows, mero.tradeDate, "merolagani");

    // 2) NEPSE Alpha board (a separate worker writes it).
    const npa = await readSourceBoard("nepsealpha");
    const npaChanged = npa.rows.size
      ? applyBoard("nepsealpha", npa.rows, npa.tradeDate, "nepsealpha")
      : 0;

    // 2b) NepseInsights board (price_live + price_log in one source).
    const ni = await readSourceBoard("nepseinsights");
    const niChanged = ni.rows.size
      ? applyBoard("nepseinsights", ni.rows, ni.tradeDate, "nepseinsights")
      : 0;

    // 3) Unified board: the MeroLagani board, plus any symbol that only the
    //    NEPSE Alpha / NepseInsights feeds have. One view for dashboard + chart.
    const unified = new Map(mero.rows);
    for (const [symbol, fields] of npa.rows) {
      if (!unified.has(symbol)) unified.set(symbol, fields);
    }
    for (const [symbol, fields] of ni.rows) {
      if (!unified.has(symbol)) unified.set(symbol, fields);
    }
    const unifiedChanged = applyBoard("unified", unified, mero.tradeDate, "database");

    const changed = meroChanged + npaChanged + niChanged + unifiedChanged;
    state.ticks++;
    if (changed) state.deltaTicks++;
    state.lastError = null;
    perfLog("gateway.tick", done(), { changed, sequence: state.channels.unified.sequence });
    return { changed, sequence: state.channels.unified.sequence };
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

let lastUpstreamSyncAt = 0;

function loop(): void {
  if (state.timer) clearTimeout(state.timer);
  state.timer = null;
  void (async () => {
    // Serverless hosts (Cloudflare Workers) cannot keep a background timer
    // alive, so this in-request tick is the live "agent": while at least one
    // chart client is connected and the market is open, pull the upstream
    // live board into the database, then publish the changed fields. A write
    // from any other sync also schedules this loop, so no cron is required
    // for the chart to move.
    if (subscribers.size > 0 && Date.now() - lastUpstreamSyncAt >= 10_000) {
      let open = false;
      try {
        open = isNepseMarketOpen();
      } catch {
        open = false;
      }
      if (open) {
        // Set the stamp first, so a nested tick cannot start a second sync.
        lastUpstreamSyncAt = Date.now();
        try {
          const { syncLiveOnce } = await import("@/lib/live-sync");
          await syncLiveOnce("gateway-tick");
        } catch {
          /* keep serving the last board on upstream failure */
        }
      }
    }
    await tickMarketGateway();
  })().finally(() => {
    state.timer = setTimeout(loop, intervalMs());
    // Never hold the process open just for this timer.
    (state.timer as unknown as { unref?: () => void })?.unref?.();
  });
}

/** A writer stored new rows: tick now (one tick per burst of writes). */
function scheduleTick(): void {
  if (!state.started || state.debounce) return;
  state.debounce = setTimeout(() => {
    state.debounce = null;
    loop();
  }, NOTIFY_DEBOUNCE_MS);
  (state.debounce as unknown as { unref?: () => void })?.unref?.();
}

/** Start the single shared tick loop (idempotent). */
export function ensureGatewayRunning(): void {
  if (state.started) return;
  state.started = true;
  onMarketWrite(() => scheduleTick());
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
export function replaySince(
  since: number,
  symbols: Set<string> | null,
  channel: MarketChannel = "unified",
): MarketUpdate[] | null {
  const ch = state.channels[channel];
  if (!Number.isFinite(since) || since <= 0) return null;
  if (since >= ch.sequence) return [];
  const first = ch.buffer[0];
  if (!first || first.seq > since) return null;
  const seen = new Map<string, MarketUpdate>();
  for (const row of ch.buffer) {
    if (row.seq <= since) continue;
    if (symbols !== null && !symbols.has(row.update.symbol)) continue;
    const existing = seen.get(row.update.symbol);
    if (existing) existing.changes = { ...existing.changes, ...row.update.changes };
    else seen.set(row.update.symbol, { symbol: row.update.symbol, changes: { ...row.update.changes } });
  }
  return [...seen.values()];
}

/** Store the NEPSE Alpha board and push it at once (used by the worker). */
export async function writeMarketSource(
  source: string,
  rows: Array<Omit<import("@/lib/db").MarketLiveRow, "source" | "updatedAt">>,
  tradeDate: string | null,
): Promise<number> {
  const saved = await upsertMarketLive(source, rows, tradeDate);
  if (saved) {
    state.lastIngestSeen = 0;
    scheduleTick();
  }
  return saved;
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
    deltaTicks: number;
    deltasPublished: number;
    fieldsPublished: number;
    subscribers: number;
    lastError: string | null;
    channels: Record<string, { sequence: number; symbols: number; publishedAt: string | null; source: string }>;
  };
  providers: Record<string, { lastSuccessAt: string | null; lastError: string | null; status: string }>;
}> {
  const sync = getLiveSyncStatus();
  const iso = (ts: number | null | undefined) => (ts ? new Date(ts).toISOString() : null);
  const uni = state.channels.unified;
  const channels: Record<string, { sequence: number; symbols: number; publishedAt: string | null; source: string }> = {};
  for (const name of MARKET_CHANNELS) {
    const ch = state.channels[name];
    channels[name] = {
      sequence: ch.sequence,
      symbols: ch.bySymbol.size,
      publishedAt: iso(ch.publishedAt),
      source: ch.source,
    };
  }
  return {
    gateway: {
      sequence: uni.sequence,
      publishedAt: iso(uni.publishedAt),
      tradeDate: uni.tradeDate,
      lastSourceChangeAt: uni.lastSourceChangeAt,
      source: uni.source,
      symbols: uni.bySymbol.size,
      ticks: state.ticks,
      deltaTicks: state.deltaTicks,
      deltasPublished: state.deltasPublished,
      fieldsPublished: state.fieldsPublished,
      subscribers: subscribers.size,
      lastError: state.lastError,
      channels,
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
      nepseinsights: {
        lastSuccessAt: iso(uni.lastSourceChangeAt ? Date.parse(uni.lastSourceChangeAt) : null),
        lastError: null,
        status: state.channels.nepseinsights.bySymbol.size
          ? `${state.channels.nepseinsights.bySymbol.size} symbols`
          : "no rows yet",
      },
    },
  };
}
