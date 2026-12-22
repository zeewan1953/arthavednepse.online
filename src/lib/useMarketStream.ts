"use client";

import { useCallback, useEffect, useState } from "react";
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
  /** True while the shown rows come from the cache and no live update arrived. */
  restoredFromCache: boolean;
};

const INITIAL: MarketStreamState = {
  rows: new Map(),
  sequence: 0,
  connected: false,
  transport: "",
  lastMessageAt: null,
  tradeDate: null,
  source: "",
  restoredFromCache: false,
};

/** Data older than this is not presented as live. */
export const STALE_AFTER_MS = 90_000;
/** Give up waiting for the WebSocket and use SSE. */
const WS_OPEN_TIMEOUT_MS = 4000;
const BACKOFF_MS = [1000, 2000, 4000, 8000, 16000, 30000];

type Listener = (state: MarketStreamState) => void;

type Conn = {
  key: string;
  symbols: string[] | null;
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
};

// One connection per distinct symbol set, shared by every hook in the page.
const connections = new Map<string, Conn>();
let visibilityBound = false;
/** Cached port lookup, so the page asks for it at most once. */
let wsPortPromise: Promise<number | null> | null = null;

function keyFor(symbols: string[] | null): string {
  return symbols && symbols.length ? [...symbols].sort().join(",") : "*";
}

function emit(conn: Conn) {
  for (const l of conn.listeners) l(conn.state);
}

function scheduleSave(conn: Conn) {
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

function applySnapshot(conn: Conn, rows: Record<string, MarketFields>, sequence: number, tradeDate: string | null, source: string) {
  const next = new Map<string, MarketFields>();
  for (const [symbol, fields] of Object.entries(rows ?? {})) next.set(symbol, fields);
  if (next.size === 0) return;
  conn.state = {
    ...conn.state,
    rows: next,
    sequence: Math.max(conn.state.sequence, sequence || 0),
    tradeDate: tradeDate ?? conn.state.tradeDate,
    source: source || conn.state.source,
    restoredFromCache: false,
  };
  emit(conn);
  scheduleSave(conn);
}

function applyDeltas(conn: Conn, updates: Array<{ symbol: string; changes: Partial<MarketFields> }>, sequence: number) {
  if (!updates?.length) return;
  const rows = new Map(conn.state.rows);
  for (const u of updates) {
    const prev = rows.get(u.symbol);
    rows.set(u.symbol, { ...(prev ?? {}), ...u.changes } as MarketFields);
  }
  conn.state = { ...conn.state, rows, sequence: Math.max(conn.state.sequence, sequence || 0) };
  emit(conn);
  scheduleSave(conn);
}

function handleFrame(conn: Conn, event: string, data: any) {
  if (event === "market_snapshot") {
    conn.state = { ...conn.state, connected: true, lastMessageAt: Date.now() };
    applySnapshot(conn, data?.rows ?? {}, Number(data?.sequence) || 0, data?.tradeDate ?? null, String(data?.source ?? ""));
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
    conn.ws.send(JSON.stringify({ type: "subscribe", symbols: conn.symbols, since: conn.state.sequence }));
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
      try {
        handleFrame(conn, ev, JSON.parse((e as MessageEvent).data));
      } catch {
        /* malformed frame: keep the state we have */
      }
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
    ws.send(JSON.stringify({ type: "subscribe", symbols: conn.symbols, since: conn.state.sequence }));
  };
  ws.onmessage = (e) => {
    try {
      const frame = JSON.parse(String(e.data)) as { event: string; data: unknown };
      handleFrame(conn, frame.event, frame.data);
    } catch {
      /* malformed frame */
    }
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
      restoredFromCache: true,
    };
    emit(conn);
  } finally {
    conn.hydrating = false;
  }
}

function getConn(symbols: string[] | null): Conn {
  const key = keyFor(symbols);
  let conn = connections.get(key);
  if (!conn) {
    conn = {
      key,
      symbols,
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
export function useMarketStream(symbols?: string[] | null): MarketStreamState & {
  getRow: (symbol: string) => MarketFields | null;
} {
  const symbolKey = keyFor(symbols ?? null);
  const [state, setState] = useState<MarketStreamState>(INITIAL);

  useEffect(() => {
    const list = symbolKey === "*" ? null : symbolKey.split(",");
    const conn = getConn(list);
    const listener: Listener = (s) => setState(s);
    conn.listeners.add(listener);
    listener(conn.state);

    if (!visibilityBound && typeof document !== "undefined") {
      visibilityBound = true;
      document.addEventListener("visibilitychange", onVisibility);
    }
    if (typeof document === "undefined" || document.visibilityState !== "hidden") {
      void hydrate(conn);
      connect(conn);
    }

    return () => {
      conn.listeners.delete(listener);
      // A shared connection stays open for the other components.
      if (!conn.listeners.size) disconnect(conn);
    };
  }, [symbolKey]);

  const getRow = useCallback(
    (symbol: string) => state.rows.get(symbol.toUpperCase()) ?? null,
    [state.rows],
  );

  return { ...state, getRow };
}

/** Freshness verdict for the UI. Never says "live" for cached data. */
export function marketFreshness(state: MarketStreamState, now = Date.now()): {
  label: string;
  level: "live" | "stale" | "offline";
  ageMs: number | null;
} {
  const ageMs = state.lastMessageAt ? now - state.lastMessageAt : null;
  if (!state.connected) {
    return { label: state.rows.size ? (state.restoredFromCache ? "Cached" : "Offline") : "Offline", level: "offline", ageMs };
  }
  if (state.restoredFromCache || ageMs === null || ageMs > STALE_AFTER_MS) {
    return { label: state.restoredFromCache ? "Cached" : "Stale", level: "stale", ageMs };
  }
  return { label: "Live", level: "live", ageMs };
}
