"use client";

import { useCallback, useEffect, useState } from "react";
import { perfMark } from "@/lib/telemetry/timing";
import { parseMarketFrame, parseMarketBuffer } from "@/lib/marketFrameWorker";
import { binaryFrameToMarketMessage } from "@/lib/gateway/binary-frame";
import type { MarketChannel } from "@/lib/gateway/market-gateway";
import {
  MARKET_CACHE_MAX_AGE_MS,
  readMarketCache,
  writeMarketCache,
  type CachedFields,
} from "@/lib/marketCache";

export type MarketFields = CachedFields;

export type MarketStreamState = {
  rows: Map<string, MarketFields>;
  /** Sequence of the last applied message (0 = nothing applied yet). */
  sequence: number;
  connected: boolean;
  /** "websocket" | "sse" | "" (not connected) */
  transport: "websocket" | "sse" | "";
  /** Last time a message of any kind arrived. */
  lastMessageAt: number | null;
  tradeDate: string | null;
  source: string;
  lastSourceChangeAt: string | null;
  /** True while the shown rows come from the cache and no live update arrived. */
  restoredFromCache: boolean;
  /** Server stamp of the last real board write (null when unknown). */
  valuesUpdatedAt: number | null;
  /** Server says the values themselves are old (2+ sync intervals). */
  stale: boolean;
};

const INITIAL: MarketStreamState = {
  rows: new Map(),
  sequence: 0,
  connected: false,
  transport: "",
  lastMessageAt: null,
  tradeDate: null,
  source: "",
  lastSourceChangeAt: null,
  restoredFromCache: false,
  valuesUpdatedAt: null,
  stale: false,
};

/** Data older than this is not presented as live. */
export const STALE_AFTER_MS = 90_000;
/** Give up waiting for the WebSocket and use SSE. */
const WS_OPEN_TIMEOUT_MS = 4000;
/** An open socket that says nothing for this long is treated as dead. */
const DEAD_AFTER_MS = 45_000;
/**
 * Delta batching: new rows are applied to the state at once, but the screen
 * is re-rendered at most this often. A busy tick stream no longer forces a
 * render on every message; the user sees a steady, readable update.
 */
// The board is batched, not rendered per tick. 200 ms keeps the UI close to
// the socket without re-rendering the page hundreds of times a minute.
const FLUSH_MS = 200;
const BACKOFF_MS = [1000, 2000, 4000, 8000, 16000, 30000];

type Listener = (state: MarketStreamState) => void;

type Conn = {
  key: string;
  symbols: string[] | null;
  /** "unified" = merged board; a feed name = that feed only. */
  channel: MarketChannel;
  es: EventSource | null;
  ws: WebSocket | null;
  state: MarketStreamState;
  listeners: Set<Listener>;
  saveTimer: ReturnType<typeof setTimeout> | null;
  retryTimer: ReturnType<typeof setTimeout> | null;
  openTimer: ReturnType<typeof setTimeout> | null;
  attempt: number;
  wsPort: number | null;
  wsPortChecked: boolean;
  hydrating: boolean;
  closedByUs: boolean;
  parseChain: Promise<void>;
  flushTimer: ReturnType<typeof setTimeout> | null;
};

// One connection per distinct symbol set, shared by every hook in the page.
const connections = new Map<string, Conn>();

/**
 * One app-wide view of the merged board, readable outside React.
 *
 * Pages that still call usePoll("/api/live") read this instead of making
 * their own HTTP request, so one socket feeds every surface. Nothing is
 * fetched here: this only mirrors the state the stream already has.
 */
let unifiedState: MarketStreamState | null = null;
const stateListeners = new Set<(state: MarketStreamState) => void>();

export function getUnifiedStreamState(): MarketStreamState | null {
  return unifiedState;
}

/** True when the socket is up and holds rows, so a poll is unnecessary. */
export function isMarketStreamLive(): boolean {
  return Boolean(unifiedState?.connected && unifiedState.rows.size > 0);
}

/** Subscribe to every merged-board change. Calls back once with the current state. */
export function subscribeUnifiedStream(cb: (state: MarketStreamState) => void): () => void {
  stateListeners.add(cb);
  if (unifiedState) cb(unifiedState);
  return () => {
    stateListeners.delete(cb);
  };
}
let visibilityBound = false;
let restFallbackBound = false;
function ensureRestFallback() {
  if (restFallbackBound || typeof window === "undefined") return;
  restFallbackBound = true;
  const timer = setInterval(async () => {
    for (const conn of connections.values()) {
      if (!conn.listeners.size) continue;
      // Dead-connection check: an open socket that has been silent for too
      // long is closed here, and the normal backoff path opens a new one.
      if (conn.ws && conn.ws.readyState === WebSocket.OPEN) {
        const last = conn.state.lastMessageAt ?? 0;
        if (last && Date.now() - last > DEAD_AFTER_MS) {
          try {
            conn.ws.close();
          } catch {
            /* ignore */
          }
        }
        continue;
      }
      if (conn.state.connected) continue;
      // Only the merged board has a REST fallback endpoint.
      if (conn.channel !== "unified") continue;
      // Only poll if disconnected for a while.
      const last = conn.state.lastMessageAt ?? 0;
      if (last && Date.now() - last < 30_000) continue;
      try {
        const res = await fetch("/api/live", { cache: "no-store" });
        if (!res.ok) continue;
        const j = (await res.json()) as { data?: Array<{ symbol: string; lastTradedPrice: number; percentageChange: number; totalTradeQuantity: number; totalTradeValue: number; openPrice: number; highPrice: number; lowPrice: number }> };
        const rows: Record<string, MarketFields> = {};
        for (const r of j?.data ?? []) {
          rows[r.symbol] = {
            ltp: r.lastTradedPrice ?? null,
            pct: r.percentageChange ?? null,
            volume: r.totalTradeQuantity ?? null,
            value: r.totalTradeValue ?? null,
            open: r.openPrice ?? null,
            high: r.highPrice ?? null,
            low: r.lowPrice ?? null,
          };
        }
        if (Object.keys(rows).length) {
          applySnapshot(conn, rows, conn.state.sequence, conn.state.tradeDate, "rest-fallback");
          conn.state = { ...conn.state, connected: false, transport: conn.state.transport };
          emit(conn);
        }
      } catch {
        /* ignore: keep trying */
      }
    }
  }, 20_000);
  (timer as unknown as { unref?: () => void })?.unref?.();
}
/** Cached port lookup, so the page asks for it at most once. */
let wsPortPromise: Promise<number | null> | null = null;

function keyFor(symbols: string[] | null, channel: MarketChannel): string {
  const list = symbols && symbols.length ? [...symbols].sort().join(",") : "*";
  return `${channel}|${list}`;
}

function emit(conn: Conn) {
  if (conn.flushTimer) {
    clearTimeout(conn.flushTimer);
    conn.flushTimer = null;
  }
  for (const l of conn.listeners) l(conn.state);
  if (conn.channel === "unified") {
    unifiedState = conn.state;
    try { (window as any).__nepseStreamState = conn.state; } catch { /* ignore */ }
    for (const cb of stateListeners) cb(conn.state);
  }
}

/** Deliver the latest state once per FLUSH_MS, not once per message. */
function scheduleEmit(conn: Conn) {
  if (conn.flushTimer) return;
  conn.flushTimer = setTimeout(() => {
    conn.flushTimer = null;
    for (const l of conn.listeners) l(conn.state);
    if (conn.channel === "unified") {
      unifiedState = conn.state;
      try { (window as any).__nepseStreamState = conn.state; } catch { /* ignore */ }
      for (const cb of stateListeners) cb(conn.state);
    }
  }, FLUSH_MS);
}

function scheduleSave(conn: Conn) {
  // The IndexedDB cache holds the merged board only.
  if (conn.channel !== "unified") return;
  if (conn.saveTimer) return;
  conn.saveTimer = setTimeout(() => {
    conn.saveTimer = null;
    if (conn.state.rows.size === 0) return;
    void writeMarketCache({
      savedAt: Date.now(),
      sequence: conn.state.sequence,
      tradeDate: conn.state.tradeDate,
      source: conn.state.source,
      rows: Object.fromEntries(conn.state.rows),
    });
  }, 3000);
}

function applySnapshot(conn: Conn, rows: Record<string, MarketFields>, sequence: number, tradeDate: string | null, source: string, lastSourceChangeAt: string | null = null) {
  const done = perfMark("client.applySnapshot");
  const next = new Map<string, MarketFields>();
  for (const [symbol, fields] of Object.entries(rows ?? {})) next.set(symbol, fields);
  if (next.size === 0) return;
  conn.state = {
    ...conn.state,
    rows: next,
    sequence: Math.max(conn.state.sequence, sequence || 0),
    tradeDate: tradeDate ?? conn.state.tradeDate,
    source: source || conn.state.source,
    lastSourceChangeAt: lastSourceChangeAt ?? conn.state.lastSourceChangeAt,
    restoredFromCache: false,
  };
  emit(conn);
  scheduleSave(conn);
  done();
}

function applyDeltas(conn: Conn, updates: Array<{ symbol: string; changes: Partial<MarketFields> }>, sequence: number) {
  const done = perfMark("client.applyDeltas");
  if (!updates?.length) { done(); return; }
  const rows = new Map(conn.state.rows);
  for (const u of updates) {
    const prev = rows.get(u.symbol);
    rows.set(u.symbol, { ...(prev ?? {}), ...u.changes } as MarketFields);
  }
  conn.state = { ...conn.state, rows, sequence: Math.max(conn.state.sequence, sequence || 0) };
  // Batched: the state is ready now, the screen updates on the next flush.
  scheduleEmit(conn);
  scheduleSave(conn);
  done();
}

function handleFrame(conn: Conn, event: string, data: any) {
  const done = perfMark(`client.frame.${event}`);
  // A socket carries one channel. Ignore anything tagged for another.
  if (data?.channel && data.channel !== conn.channel) { done(); return; }
  // Value freshness travels with every frame. It is set by the server from the
  // last real board write, so a connected-but-silent socket is not "Live".
  const stamp = data?.valuesUpdatedAt ? Date.parse(String(data.valuesUpdatedAt)) : NaN;
  if (Number.isFinite(stamp) || typeof data?.stale === "boolean") {
    conn.state = {
      ...conn.state,
      valuesUpdatedAt: Number.isFinite(stamp) ? stamp : conn.state.valuesUpdatedAt,
      stale: typeof data?.stale === "boolean" ? data.stale : conn.state.stale,
    };
  }
  if (event === "market_snapshot") {
    conn.state = { ...conn.state, connected: true, lastMessageAt: Date.now() };
    applySnapshot(conn, data?.rows ?? {}, Number(data?.sequence) || 0, data?.tradeDate ?? null, String(data?.source ?? ""), data?.lastSourceChangeAt ?? null);
    return;
  }
  if (event === "market_delta") {
    const seq = Number(data?.sequence) || 0;
    // Full-stream clients see every batch, so a jump means a lost message:
    // ask for a snapshot instead of applying an incomplete state.
    if (conn.symbols === null && conn.state.sequence > 0 && seq > conn.state.sequence + 1) {
      resubscribe(conn);
      return;
    }
    conn.state = { ...conn.state, connected: true, lastMessageAt: Date.now() };
    applyDeltas(conn, data?.updates ?? [], seq);
    if (data?.tradeDate) conn.state = { ...conn.state, tradeDate: data.tradeDate };
    if (data?.lastSourceChangeAt) conn.state = { ...conn.state, lastSourceChangeAt: data.lastSourceChangeAt };
    return;
  }
  if (event === "ping" || event === "pong" || event === "hello" || event === "connected") {
    conn.state = { ...conn.state, connected: true, lastMessageAt: Date.now() };
    emit(conn);
  }
}

function fetchWsPort(): Promise<number | null> {
  if (!wsPortPromise) {
    wsPortPromise = fetch("/api/gateway/health", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => (j?.ws?.running && j.ws.port ? Number(j.ws.port) : null))
      .catch(() => null);
  }
  return wsPortPromise;
}

function clearTimers(conn: Conn) {
  if (conn.retryTimer) clearTimeout(conn.retryTimer);
  if (conn.openTimer) clearTimeout(conn.openTimer);
  conn.retryTimer = null;
  conn.openTimer = null;
}

function closeSockets(conn: Conn) {
  if (conn.es) {
    conn.es.close();
    conn.es = null;
  }
  if (conn.ws) {
    try {
      conn.ws.close();
    } catch {
      /* ignore */
    }
    conn.ws = null;
  }
}

function resubscribe(conn: Conn) {
  if (conn.ws && conn.ws.readyState === WebSocket.OPEN) {
    conn.ws.send(JSON.stringify({ type: "subscribe", symbols: conn.symbols, since: conn.state.sequence, channel: conn.channel, binary: conn.channel === "unified" }));
  } else if (conn.es) {
    // SSE: reopen with the last sequence so the server replays the gap.
    conn.es.close();
    conn.es = null;
    connectSse(conn);
  }
}

function markDown(conn: Conn) {
  conn.state = { ...conn.state, connected: false, transport: "" };
  emit(conn);
}

function scheduleRetry(conn: Conn) {
  if (conn.closedByUs || !conn.listeners.size) return;
  const delay = BACKOFF_MS[Math.min(conn.attempt, BACKOFF_MS.length - 1)];
  conn.attempt++;
  if (conn.retryTimer) clearTimeout(conn.retryTimer);
  conn.retryTimer = setTimeout(() => {
    conn.retryTimer = null;
    connect(conn);
  }, delay);
}

function connectSse(conn: Conn) {
  if (conn.es || typeof EventSource === "undefined") return;
  const qs = new URLSearchParams();
  qs.set("channel", conn.channel);
  if (conn.symbols?.length) qs.set("symbols", conn.symbols.join(","));
  if (conn.state.sequence > 0) qs.set("since", String(conn.state.sequence));
  const es = new EventSource(`/api/stream/market${qs.toString() ? `?${qs}` : ""}`);
  conn.es = es;
  conn.state = { ...conn.state, transport: "sse" };

  es.onopen = () => {
    conn.attempt = 0;
    conn.state = { ...conn.state, connected: true, lastMessageAt: Date.now(), transport: "sse" };
    emit(conn);
  };
  es.onerror = () => {
    markDown(conn);
    // EventSource retries by itself; if it stays down the browser keeps trying.
  };
  for (const ev of ["market_snapshot", "market_delta", "ping"]) {
    es.addEventListener(ev, (e) => {
      const raw = (e as MessageEvent).data;
      conn.parseChain = conn.parseChain.then(async () => {
        // The SSE route sends the payload directly (not wrapped in {event,data}),
        // so parse it as-is and hand the whole object to handleFrame.
        try {
          const data = JSON.parse(String(raw));
          handleFrame(conn, ev, data);
        } catch {
          /* malformed frame: keep the state we have */
        }
      }).catch(() => {
        /* malformed frame: keep the state we have */
      });
    });
  }
}

function connectWs(conn: Conn, port: number) {
  if (conn.ws) return;
  const proto = location.protocol === "https:" ? "wss" : "ws";
  let ws: WebSocket;
  try {
    ws = new WebSocket(`${proto}://${location.hostname}:${port}/`);
  } catch {
    connectSse(conn);
    return;
  }
  conn.ws = ws;

  conn.openTimer = setTimeout(() => {
    // No open event: the port is probably not reachable from the browser.
    if (ws.readyState !== WebSocket.OPEN) {
      try {
        ws.close();
      } catch {
        /* ignore */
      }
      conn.ws = null;
      connectSse(conn);
    }
  }, WS_OPEN_TIMEOUT_MS);

  ws.onopen = () => {
    if (conn.openTimer) clearTimeout(conn.openTimer);
    conn.openTimer = null;
    conn.attempt = 0;
    conn.state = { ...conn.state, connected: true, lastMessageAt: Date.now(), transport: "websocket" };
    emit(conn);
    ws.send(JSON.stringify({ type: "subscribe", symbols: conn.symbols, since: conn.state.sequence, channel: conn.channel, binary: conn.channel === "unified" }));
  };
  ws.onmessage = (e) => {
    const data = e.data;
    if (data instanceof ArrayBuffer) {
      conn.parseChain = conn.parseChain.then(async () => {
        const parsed = await parseMarketBuffer(data);
        if (!parsed || parsed.kind !== "binary") return;
        const msg = binaryFrameToMarketMessage(parsed.frame as any);
        if (msg) handleFrame(conn, msg.event, msg.data);
      }).catch(() => {
        /* malformed frame: keep the state we have */
      });
      return;
    }
    const raw = String(data);
    conn.parseChain = conn.parseChain.then(async () => {
      const frame = await parseMarketFrame(raw);
      if (!frame) return;
      if (frame.kind === "json") {
        const ev = frame.event || (frame.data as { type?: string } | null)?.type || "";
        if (ev) handleFrame(conn, ev, frame.data);
      }
    }).catch(() => {
      /* malformed frame: keep the state we have */
    });
  };
  ws.onerror = () => {
    /* the close handler decides what happens next */
  };
  ws.onclose = () => {
    if (conn.openTimer) clearTimeout(conn.openTimer);
    conn.openTimer = null;
    conn.ws = null;
    markDown(conn);
    if (conn.closedByUs || !conn.listeners.size) return;
    // Fall back to SSE when the socket never opened; otherwise retry with backoff.
    if (conn.attempt === 0) connectSse(conn);
    else scheduleRetry(conn);
  };
}

function connect(conn: Conn) {
  // A fresh connect() call means the caller wants the link up again (mount or
  // retry). Clear the "closed by us" flag so a previously disconnected
  // connection can reopen instead of staying stuck.
  if (typeof window !== "undefined" && document.visibilityState === "visible") {
    conn.closedByUs = false;
  }
  if (conn.closedByUs || typeof window === "undefined") return;
  if (conn.es || (conn.ws && conn.ws.readyState <= 1)) return;
  void (async () => {
    if (!conn.wsPortChecked) {
      conn.wsPortChecked = true;
      conn.wsPort = await fetchWsPort();
    }
    if (conn.closedByUs) return;
    if (conn.wsPort) connectWs(conn, conn.wsPort);
    else connectSse(conn);
  })();
}

function disconnect(conn: Conn) {
  conn.closedByUs = true;
  clearTimers(conn);
  closeSockets(conn);
  markDown(conn);
}

function onVisibility() {
  if (typeof document === "undefined") return;
  const visible = document.visibilityState === "visible";
  for (const conn of connections.values()) {
    if (!conn.listeners.size) continue;
    if (visible) {
      if (conn.closedByUs) {
        conn.closedByUs = false;
        conn.attempt = 0;
        connect(conn);
      }
    } else {
      disconnect(conn);
    }
  }
}

async function hydrate(conn: Conn) {
  if (conn.channel !== "unified") return;
  if (conn.hydrating || conn.state.rows.size > 0) return;
  conn.hydrating = true;
  try {
    const rec = await readMarketCache();
    if (!rec || conn.state.rows.size > 0) return;
    if (Date.now() - rec.savedAt > MARKET_CACHE_MAX_AGE_MS) return;
    // Never present restored rows as live.
    conn.state = {
      rows: new Map(Object.entries(rec.rows)),
      sequence: rec.sequence,
      connected: conn.state.connected,
      transport: conn.state.transport,
      lastMessageAt: conn.state.lastMessageAt,
      tradeDate: rec.tradeDate,
      source: rec.source,
      lastSourceChangeAt: conn.state.lastSourceChangeAt,
      restoredFromCache: true,
      valuesUpdatedAt: rec.savedAt,
      stale: false,
    };
    emit(conn);
  } finally {
    conn.hydrating = false;
  }
}

function getConn(symbols: string[] | null, channel: MarketChannel): Conn {
  const key = keyFor(symbols, channel);
  let conn = connections.get(key);
  if (!conn) {
    conn = {
      key,
      symbols,
      channel,
      es: null,
      ws: null,
      state: INITIAL,
      listeners: new Set(),
      saveTimer: null,
      retryTimer: null,
      openTimer: null,
      attempt: 0,
      wsPort: null,
      wsPortChecked: false,
      hydrating: false,
      closedByUs: false,
      parseChain: Promise.resolve(),
      flushTimer: null,
    };
    connections.set(key, conn);
  }
  return conn;
}

/**
 * Live market state from one shared connection.
 *
 * Transport order: WebSocket first (real server push), SSE as the fallback
 * when the socket cannot open. Both carry the same snapshot/delta frames, so a
 * transport switch never changes the UI logic.
 *
 * - One connection per distinct symbol set, shared by every component.
 * - The snapshot is cached in IndexedDB and restored after a reload (marked
 *   `restoredFromCache`, so the UI shows it as not live yet).
 * - Only changed fields arrive after that; each carries a sequence number.
 *   A gap on the full stream triggers a fresh snapshot.
 * - The connection closes while the tab is hidden and reopens when it returns.
 */
export function useMarketStream(
  symbols?: string[] | null,
  channel: MarketChannel = "unified",
): MarketStreamState & {
  getRow: (symbol: string) => MarketFields | null;
} {
  const symbolKey = keyFor(symbols ?? null, channel);
  const [state, setState] = useState<MarketStreamState>(INITIAL);

  useEffect(() => {
    const listKey = symbolKey.slice(symbolKey.indexOf("|") + 1);
    const list = listKey === "*" ? null : listKey.split(",");
    const conn = getConn(list, channel);
    const listener: Listener = (s) => setState(s);
    conn.listeners.add(listener);
    listener(conn.state);
    // Reopening a previously closed shared connection: clear the flag so the
    // socket can come back up on this mount.
    if (conn.closedByUs && typeof document !== "undefined" && document.visibilityState === "visible") {
      conn.closedByUs = false;
    }

    if (!visibilityBound && typeof document !== "undefined") {
      visibilityBound = true;
      document.addEventListener("visibilitychange", onVisibility);
    }
    if (typeof document === "undefined" || document.visibilityState !== "hidden") {
      void hydrate(conn);
      connect(conn);
    }
    ensureRestFallback();

    return () => {
      conn.listeners.delete(listener);
      // A shared connection stays open for the other components.
      if (!conn.listeners.size) disconnect(conn);
    };
  }, [symbolKey, channel]);

  const getRow = useCallback(
    (symbol: string) => state.rows.get(symbol.toUpperCase()) ?? null,
    [state.rows],
  );

  return { ...state, getRow };
}

/** Freshness verdict for the UI. Never says "live" for cached data. */
export function useMarketRow(symbol: string): MarketFields | null {
  const stream = useMarketStream();
  return (stream.rows.get(symbol.toUpperCase()) ?? null);
}

export function marketFreshness(state: MarketStreamState, now = Date.now()): {
  label: string;
  level: "live" | "stale" | "offline";
  ageMs: number | null;
} {
  const valueAgeMs = state.valuesUpdatedAt ? now - state.valuesUpdatedAt : null;
  const ageMs = state.lastMessageAt ? now - state.lastMessageAt : null;
  if (state.connected && (state.stale || (valueAgeMs != null && valueAgeMs > STALE_AFTER_MS))) {
    return { label: "Stale", level: "stale", ageMs: valueAgeMs ?? ageMs };
  }
  if (!state.connected) {
    return { label: state.rows.size ? (state.restoredFromCache ? "Cached" : "Offline") : "Offline", level: "offline", ageMs };
  }
  if (state.restoredFromCache || ageMs === null || ageMs > STALE_AFTER_MS) {
    return { label: state.restoredFromCache ? "Cached" : "Stale", level: "stale", ageMs };
  }
  return { label: "Live", level: "live", ageMs };
}
