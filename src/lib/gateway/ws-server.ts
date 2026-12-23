import "server-only";

/**
 * WebSocket transport for the market gateway.
 *
 * It is a transport, not a second data engine: it uses the same gateway state,
 * the same diff/publish path and the same message shapes as the SSE route.
 * Each client subscribes to the symbols it needs and receives a snapshot, then
 * only changed fields.
 *
 * It starts inside the running Next.js process (see instrumentation.ts), so it
 * shares the in-process gateway. On serverless hosts (Vercel) there is no
 * long-lived process, so it stays off and the client uses the SSE route.
 *
 * Protocol
 *   client -> {"type":"subscribe","symbols":["NABIL"],"since":123,"channel":"unified"}
 *   client -> {"type":"unsubscribe"}
 *   server -> {"event":"market_snapshot"|"market_delta"|"ping","data":{...}}
 */

import type { WebSocket, WebSocketServer as WsServer } from "ws";
import { ensureGatewayRunning, replaySince, snapshotMessage, subscribe, MARKET_CHANNELS } from "./market-gateway";
import type { MarketChannel } from "./market-gateway";
import { encodeFrame, FIELD_MASK } from "./binary-frame";
import type { MarketMessage } from "./market-gateway";
import type { BinaryMarketFields } from "./binary-frame";
import type { BinaryFrame } from "./binary-frame";

type Started = { running: boolean; port: number | null; clients: number; error: string | null };

const holder = globalThis as typeof globalThis & {
  __nepseMarketWs?: { server: WsServer; port: number; clients: Set<WebSocket> };
  __nepseMarketWsStarting?: boolean;
  __nepseMarketWsError?: string | null;
};

export function wsPort(): number | null {
  return holder.__nepseMarketWs?.port ?? null;
}

export function wsStatus(): Started {
  return {
    running: Boolean(holder.__nepseMarketWs),
    port: wsPort(),
    clients: holder.__nepseMarketWs?.clients.size ?? 0,
    error: holder.__nepseMarketWsError ?? null,
  };
}

function sendJson(ws: WebSocket, event: string, data: unknown, id?: number) {
  if (ws.readyState !== 1) return;
  try {
    ws.send(JSON.stringify({ event, data, ...(id != null ? { id } : {}) }));
  } catch {
    /* a dead socket is cleaned up by its close handler */
  }
}

function marketMessageToBinary(event: string, data: unknown): BinaryFrame | null {
  const m = data as MarketMessage;
  if (!m || (m.type !== "market_snapshot" && m.type !== "market_delta")) return null;
  const kind: 0 | 1 = m.type === "market_snapshot" ? 0 : 1;
  const ts = m.timestamp ? Date.parse(m.timestamp) : Date.now();
  const frame: BinaryFrame = {
    kind,
    sequence: m.sequence ?? 0,
    timestampMs: Number.isFinite(ts) ? ts : Date.now(),
    source: m.source ?? "database",
    tradeDate: m.tradeDate ?? null,
    lastSourceChangeAt: m.lastSourceChangeAt ?? null,
  };
  if (kind === 0 && m.rows) {
    frame.rows = Object.entries(m.rows).map(([symbol, f]) => ({
      symbol,
      fields: {
        ltp: f.ltp ?? null,
        pct: f.pct ?? null,
        volume: f.volume ?? null,
        value: f.value ?? null,
        open: f.open ?? null,
        high: f.high ?? null,
        low: f.low ?? null,
      },
    }));
  }
  if (kind === 1 && m.updates) {
          frame.updates = m.updates.map((u) => {
      const changes = u.changes ?? {};
      let mask = 0;
      const values: number[] = [];
      for (const k of ["ltp", "pct", "volume", "value", "open", "high", "low"] as const) {
        if (changes[k] !== undefined) {
          mask |= FIELD_MASK[k];
          values.push(changes[k] as number);
        }
      }
      return { symbol: u.symbol, mask, values };
    });
  }
  return frame;
}

function send(ws: WebSocket, event: string, data: unknown, id?: number, binary = false) {
  if (ws.readyState !== 1) return;
  // Binary frames carry the merged board only. A per-source channel is JSON,
  // because its rows use the same field set but a different channel tag.
  const onUnified = (data as { channel?: string } | null)?.channel === "unified" || (data as { channel?: string } | null)?.channel == null;
  if (binary && onUnified && (event === "market_snapshot" || event === "market_delta")) {
    const bf = marketMessageToBinary(event, data);
    if (bf) {
      try { ws.send(encodeFrame(bf)); return; } catch { /* fall through to json */ }
    }
  }
  sendJson(ws, event, data, id);
}

export async function startMarketWebSocket(): Promise<Started> {
  if (holder.__nepseMarketWs) return wsStatus();
  if (process.env.MARKET_WS === "0") {
    holder.__nepseMarketWsError = "disabled by MARKET_WS=0";
    return wsStatus();
  }
  if (process.env.VERCEL) {
    holder.__nepseMarketWsError = "no long-lived process on Vercel; SSE is used";
    return wsStatus();
  }
  if (holder.__nepseMarketWsStarting) return wsStatus();
  holder.__nepseMarketWsStarting = true;
  holder.__nepseMarketWsError = null;

  try {
    const { WebSocketServer } = await import("ws");
    const base = Number(process.env.PORT ?? 3000) || 3000;
    const port = Number(process.env.MARKET_WS_PORT ?? base + 1);
    // Local socket only by default. Set MARKET_WS_HOST=0.0.0.0 when a device on
    // the LAN must reach it.
    const host = process.env.MARKET_WS_HOST ?? "127.0.0.1";
    const server = new WebSocketServer({ port, host });
    const clients = new Set<WebSocket>();

    await new Promise<void>((resolve, reject) => {
      server.once("listening", () => resolve());
      server.once("error", (e: Error) => reject(e));
    });

    ensureGatewayRunning();

    server.on("connection", (ws: WebSocket) => {
      clients.add(ws);
      let unsubscribe: (() => void) | null = null;
      let symbols: Set<string> | null = null;
      let channel: MarketChannel = "unified";
      let alive = true;
      let binary = false;
      // A socket that never subscribes is closed, so an abandoned tab or a
      // crashed client cannot hold a connection for ever.
      const idleTimer = setTimeout(() => {
        if (!unsubscribe) drop();
        try {
          ws.close(1000, "idle");
        } catch {
          /* already closed */
        }
      }, 60_000);
      (idleTimer as unknown as { unref?: () => void })?.unref?.();

      const drop = () => {
        alive = false;
        clearTimeout(idleTimer);
        unsubscribe?.();
        unsubscribe = null;
        clients.delete(ws);
      };

      ws.on("message", (raw) => {
        let msg: { type?: string; symbols?: string[]; since?: number };
        try {
          msg = JSON.parse(String(raw));
        } catch {
          return;
        }
        if (msg.type === "subscribe") {
          clearTimeout(idleTimer);
          binary = Boolean((msg as { binary?: boolean }).binary);
          const asked = (msg as { channel?: string }).channel;
          channel = MARKET_CHANNELS.includes(asked as MarketChannel) ? (asked as MarketChannel) : "unified";
          // One subscription per socket: a new subscribe replaces the old one.
          unsubscribe?.();
          symbols = Array.isArray(msg.symbols) && msg.symbols.length
            ? new Set(msg.symbols.map((s) => String(s).trim().toUpperCase()).filter(Boolean))
            : null;

          const replayed = replaySince(Number(msg.since), symbols, channel);
          if (replayed && replayed.length) {
            send(ws, "market_delta", {
              type: "market_delta",
              sequence: Number(msg.since),
              timestamp: new Date().toISOString(),
              source: "replay",
              channel,
              tradeDate: null,
              updates: replayed,
            }, undefined, binary);
          } else {
            send(ws, "market_snapshot", snapshotMessage(symbols, channel), undefined, binary);
          }

          // Subscribe after the first frame so no delta can slip through.
          unsubscribe = subscribe({
            symbols,
            channel,
            send: (event, data, id) => send(ws, event, data, id, binary),
          });
        } else if (msg.type === "unsubscribe") {
          unsubscribe?.();
          unsubscribe = null;
        } else if (msg.type === "ping") {
          send(ws, "pong", { ts: Date.now() });
        }
      });

      ws.on("close", drop);
      ws.on("error", drop);
      ws.on("pong", () => {
        alive = true;
      });

      send(ws, "hello", { ts: Date.now(), protocol: 1, channels: MARKET_CHANNELS }, undefined, false);
    });

    // Heartbeat: a socket that missed two pings is dropped, so a half-open
    // connection never stays "live" in the UI.
    const heartbeat = setInterval(() => {
      for (const ws of clients) {
        const state = ws as unknown as { __alive?: boolean };
        if (state.__alive === false) {
          try {
            ws.terminate();
          } catch {
            /* ignore */
          }
          clients.delete(ws);
          continue;
        }
        state.__alive = false;
        try {
          ws.ping();
        } catch {
          /* ignore */
        }
        send(ws, "ping", { ts: Date.now() });
      }
    }, 20_000);
    (heartbeat as unknown as { unref?: () => void })?.unref?.();

    holder.__nepseMarketWs = { server, port, clients };
    return wsStatus();
  } catch (e) {
    holder.__nepseMarketWsError = (e as Error)?.message ?? "WebSocket server failed to start";
    return wsStatus();
  } finally {
    holder.__nepseMarketWsStarting = false;
  }
}
