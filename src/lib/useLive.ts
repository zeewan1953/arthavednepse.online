"use client";
import { useCallback, useEffect, useState } from "react";
import { readSnapshot, writeSnapshot } from "@/lib/clientCache";
import { isMarketStreamLive, subscribeUnifiedStream } from "@/lib/useMarketStream";
import { rowsToLegacy } from "@/lib/liveRows";

/** The one endpoint the socket replaces. */
const LIVE_URL = "/api/live";

type State<T> = {
  data: T | null;
  error: string | null;
  loading: boolean;
  updatedAt: number | null;
  /** True when the displayed data came from the persisted cache and a fresh
   *  request has not completed yet (or failed). */
  stale: boolean;
};

// Re-export from shared market-hours utility
export { isNepseMarketOpen } from "@/lib/market-hours";
import { isNepseMarketOpen } from "@/lib/market-hours";

// How long a persisted poll snapshot may be shown after a reload. Fresh data
// still replaces it as soon as the network responds; this only bounds how old
// a restored snapshot can be.
const POLL_CACHE_TTL_MS = 10 * 60_000;
const POLL_CACHE_SCHEMA = 1;
const cacheKeyFor = (url: string) => `poll:v1:${url}`;

// Returns true when a payload has no real content (empty arrays / null).
// Such a payload must never replace already-shown data.
function isEmptyPayload(j: unknown): boolean {
  if (j == null) return true;
  if (Array.isArray(j)) return j.length === 0;
  if (typeof j === "object") {
    for (const v of Object.values(j as Record<string, unknown>)) {
      if (Array.isArray(v) && v.length > 0) return false;
      if (v && typeof v === "object" && Object.keys(v as object).length > 0) return false;
      if (typeof v === "string" && v.length > 0) return false;
      if (typeof v === "number" && v !== 0) return false;
      if (typeof v === "boolean" && v === true) return false;
    }
    return true;
  }
  return false;
}

type Subscriber = {
  listener: (state: State<unknown>) => void;
  intervalMs: number;
  immediate: boolean;
};

type PollEntry = {
  url: string;
  state: State<unknown>;
  subscribers: Set<Subscriber>;
  timer: ReturnType<typeof setTimeout> | null;
  inFlight: Promise<void> | null;
  /** Controller of the request that is running now (null when idle). */
  ctrl: AbortController | null;
  hydrated: boolean;
  generation: number;
};

function isHidden(): boolean {
  return typeof document !== "undefined" && document.visibilityState === "hidden";
}

const registry = new Map<string, PollEntry>();
let visibilityBound = false;
let liveBridgeBound = false;
let lastLivePersist = 0;

/**
 * Mirror the market socket into the `/api/live` poll entry, so old pages get
 * the same shape with zero HTTP requests. Each stream change patches only its
 * own state value; nothing is refetched and no component remounts.
 */
function bindLiveBridge(): void {
  if (liveBridgeBound || typeof window === "undefined") return;
  liveBridgeBound = true;
  subscribeUnifiedStream((stream) => {
    const entry = registry.get(LIVE_URL);
    if (!entry || entry.subscribers.size === 0) return;
    if (!stream.rows.size) return;
    const payload = rowsToLegacy(stream.rows);
    const at = stream.lastMessageAt ?? Date.now();
    entry.state = { data: payload, error: null, loading: false, updatedAt: at, stale: stream.restoredFromCache };
    // Write the persisted copy at most every few seconds: a fast feed must
    // not turn into a localStorage write on every tick.
    if (at - lastLivePersist > 3000) {
      lastLivePersist = at;
      persist(LIVE_URL, payload, at);
    }
    emit(entry);
  });
}

function initialState<T>(): State<T> {
  return { data: null, error: null, loading: true, updatedAt: null, stale: false };
}

function emit(entry: PollEntry) {
  for (const sub of entry.subscribers) sub.listener(entry.state);
}

function hydrate(entry: PollEntry) {
  if (entry.hydrated) return;
  entry.hydrated = true;
  const snap = readSnapshot<{ data: unknown; updatedAt: number | null }>(cacheKeyFor(entry.url), {
    maxAgeMs: POLL_CACHE_TTL_MS,
    validate: (d) => typeof d === "object" && d !== null && "data" in (d as object),
  });
  if (!snap) return;
  const { data, updatedAt } = snap.data;
  if (data == null || isEmptyPayload(data)) return;
  // Never let a cached snapshot replace data that is already newer.
  if (entry.state.data != null && (entry.state.updatedAt ?? 0) >= (updatedAt ?? 0)) return;
  entry.state = { data, error: null, loading: false, updatedAt: updatedAt ?? snap.savedAt, stale: true };
  emit(entry);
}

function persist(url: string, json: unknown, updatedAt: number) {
  if (json == null || isEmptyPayload(json)) return;
  writeSnapshot(cacheKeyFor(url), { data: json, updatedAt }, { ttlMs: POLL_CACHE_TTL_MS, schemaVersion: POLL_CACHE_SCHEMA });
}

function schedule(entry: PollEntry) {
  if (entry.timer) {
    clearTimeout(entry.timer);
    entry.timer = null;
  }
  if (entry.subscribers.size === 0) return;
  // A hidden tab does not schedule: onVisibility restarts the schedule.
  if (isHidden()) return;
  let interval = Number.POSITIVE_INFINITY;
  for (const sub of entry.subscribers) interval = Math.min(interval, sub.intervalMs);
  if (!Number.isFinite(interval)) return;
  entry.timer = setTimeout(async () => {
    entry.timer = null;
    if (entry.subscribers.size === 0) return;
    await load(entry);
    if (entry.subscribers.size > 0) schedule(entry);
  }, interval);
}

async function load(entry: PollEntry): Promise<void> {
  if (!entry.url) return;
  if (isHidden()) return;
  // The market socket already pushes this board. Do not fetch it again:
  // one socket feeds every component that used to poll this URL.
  if (entry.url === LIVE_URL && isMarketStreamLive()) return;
  // One request per URL at a time: a slow response never stacks up more.
  if (entry.inFlight) return entry.inFlight;
  const gen = ++entry.generation;
  const ctrl = new AbortController();
  entry.ctrl = ctrl;
  const run = (async () => {
    try {
      const res = await fetch(entry.url, { cache: "no-store", keepalive: true, signal: ctrl.signal, credentials: "include" });
      const json = await res.json().catch(() => null);
      if (gen !== entry.generation) return;
      if (!res.ok) {
        // Keep old data on failure; mark it stale only if it was never fresh.
        const err = (json as { error?: string } | null)?.error ?? `HTTP ${res.status}`;
        entry.state = { ...entry.state, error: err, loading: false, stale: entry.state.data != null ? entry.state.stale : false };
        emit(entry);
      } else if (isEmptyPayload(json) && entry.state.data != null) {
        // Empty response must not wipe the data already on screen.
        entry.state = { ...entry.state, error: null, loading: false };
        emit(entry);
      } else if (isEmptyPayload(json)) {
        entry.state = { ...entry.state, error: null, loading: false };
        emit(entry);
      } else {
        const now = Date.now();
        entry.state = { data: json, error: null, loading: false, updatedAt: now, stale: false };
        persist(entry.url, json, now);
        emit(entry);
      }
    } catch (e) {
      // A cancelled request is not a failure: keep the data we already show.
      entry.inFlight = null;
      if (ctrl.signal.aborted || (e as Error)?.name === "AbortError") return;
      if (gen !== entry.generation) return;
      entry.state = { ...entry.state, error: (e as Error).message, loading: false };
      emit(entry);
    } finally {
      if (entry.ctrl === ctrl) entry.ctrl = null;
    }
  })();
  entry.inFlight = run;
  try {
    await run;
  } finally {
    if (entry.inFlight === run) entry.inFlight = null;
  }
}

function onVisibility() {
  if (typeof document === "undefined") return;
  const visible = document.visibilityState === "visible";
  for (const entry of registry.values()) {
    if (entry.subscribers.size === 0) continue;
    if (visible) {
      // Controlled refresh, then resume the single schedule.
      void load(entry);
      schedule(entry);
    } else {
      // Hidden: no timers, and drop the request nobody can see.
      if (entry.timer) {
        clearTimeout(entry.timer);
        entry.timer = null;
      }
      entry.ctrl?.abort();
    }
  }
}

function acquire<T>(url: string, intervalMs: number, listener: (state: State<T>) => void, immediate: boolean): () => void {
  let entry = registry.get(url);
  if (!entry) {
    const created: PollEntry = {
      url,
      state: initialState<unknown>(),
      subscribers: new Set(),
      timer: null,
      inFlight: null,
      ctrl: null,
      hydrated: false,
      generation: 0,
    };
    registry.set(url, created);
    entry = created;
  }
  const sub: Subscriber = { listener: listener as (state: State<unknown>) => void, intervalMs, immediate };
  entry.subscribers.add(sub);
  bindLiveBridge();
  if (!visibilityBound && typeof document !== "undefined") {
    visibilityBound = true;
    document.addEventListener("visibilitychange", onVisibility);
  }
  // Show the persisted snapshot (if any) right away — before the first fetch.
  hydrate(entry);
  // Deliver the current state to the new subscriber synchronously.
  sub.listener(entry.state);
  // Fire an immediate fetch for a subscriber that asked for it (once per burst).
  if (immediate) void load(entry);
  schedule(entry);

  return () => {
    const cur = registry.get(url);
    if (!cur) return;
    cur.subscribers.delete(sub);
    if (cur.subscribers.size === 0) {
      if (cur.timer) {
        clearTimeout(cur.timer);
        cur.timer = null;
      }
      // Keep the request running: aborting on StrictMode unmount cancels the
      // fetch and leaves stale cached data on screen.
    }
  };
}

/**
 * Polls a JSON endpoint on an interval. Used for live market data.
 *
 * - All components polling the same URL share ONE poller and ONE in-flight
 *   request (the fastest requested interval wins), so mounting AppHeader +
 *   ticker + summary bar no longer multiplies network traffic.
 * - The last valid payload is persisted (see clientCache) and restored after a
 *   browser refresh, so data stays visible while the fresh request is in
 *   flight. A fresh valid response always replaces the restored snapshot.
 * - Failures and empty responses never wipe data that is already on screen.
 */
export function usePoll<T>(url: string, intervalMs: number): State<T> & { refresh: () => void } {
  const [state, setState] = useState<State<T>>(() => initialState<T>());

  useEffect(() => {
    if (!url) return;
    // setState is stable, so the subscription survives re-renders without a ref.
    return acquire<T>(url, intervalMs, (s) => setState(s), true);
  }, [url, intervalMs]);

  const refresh = useCallback(() => {
    const entry = registry.get(url);
    if (entry) void load(entry);
  }, [url]);

  return { ...state, refresh };
}

/**
 * Persistent poll with market-hours awareness: poll often while NEPSE is open,
 * slowly when closed. Shares the same poller/cache as usePoll.
 */
export function usePersistentPoll<T>(
  url: string,
  marketIntervalMs: number,
): State<T> & { refresh: () => void; isMarketOpen: boolean } {
  const [marketOpen, setMarketOpen] = useState<boolean>(() => {
    try {
      return isNepseMarketOpen();
    } catch {
      return false;
    }
  });
  const [state, setState] = useState<State<T>>(() => initialState<T>());

  useEffect(() => {
    const checkMarket = () => setMarketOpen(isNepseMarketOpen());
    checkMarket();
    const marketCheckTimer = setInterval(checkMarket, 30_000);
    return () => clearInterval(marketCheckTimer);
  }, []);

  const interval = marketOpen ? marketIntervalMs : 5 * 60_000;

  useEffect(() => {
    if (!url) return;
    return acquire<T>(url, interval, (s) => setState(s), true);
  }, [url, interval]);

  const refresh = useCallback(() => {
    const entry = registry.get(url);
    if (entry) void load(entry);
  }, [url]);

  return { ...state, refresh, isMarketOpen: marketOpen };
}
