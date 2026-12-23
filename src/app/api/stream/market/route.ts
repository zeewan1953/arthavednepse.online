import {
  ensureGatewayRunning,
  replaySince,
  snapshotMessage,
  subscribe,
  MARKET_CHANNELS,
} from "@/lib/gateway/market-gateway";
import type { MarketChannel } from "@/lib/gateway/market-gateway";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/stream/market
 *
 * Multiplexed server-side delta stream:
 *  1. On subscribe the client gets one validated snapshot (`market_snapshot`).
 *  2. After that only changed fields are sent (`market_delta`), each with a
 *     sequence number, symbol, field changes, timestamp and source.
 *  3. `?symbols=A,B` narrows a subscription to those symbols.
 *  4. `?channel=unified|merolagani|nepsealpha` picks one stream (default
 *     `unified`, the merged board for the dashboard and the chart).
 *  5. A reconnect with the EventSource `Last-Event-ID` header (or `?since=`)
 *     replays the missed deltas from an in-memory buffer. If the gap is older
 *     than the buffer, a fresh snapshot is sent instead, so a client can never
 *     resume from a state it cannot rebuild.
 *
 * The existing /api/stream (per-symbol candle stream) is unchanged.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const symbolsParam = (url.searchParams.get("symbols") ?? "").trim();
  const symbols = symbolsParam
    ? new Set(symbolsParam.split(",").map((s) => s.trim().toUpperCase()).filter(Boolean))
    : null;
  const asked = url.searchParams.get("channel");
  const channel: MarketChannel = MARKET_CHANNELS.includes(asked as MarketChannel)
    ? (asked as MarketChannel)
    : "unified";

  const lastEventId = Number(req.headers.get("last-event-id") ?? url.searchParams.get("since") ?? "");
  ensureGatewayRunning();

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      let alive = true;
      let unsubscribe: (() => void) | null = null;
      let ping: ReturnType<typeof setInterval> | null = null;

      const send = (event: string, data: unknown, id?: number) => {
        if (!alive) return;
        try {
          const frame = `${id != null ? `id: ${id}\n` : ""}event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
          controller.enqueue(encoder.encode(frame));
        } catch {
          alive = false;
        }
      };

      const close = () => {
        if (!alive) return;
        alive = false;
        unsubscribe?.();
        unsubscribe = null;
        if (ping) clearInterval(ping);
        ping = null;
        req.signal.removeEventListener("abort", close);
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      };

      // Subscribe before the first frame, so a delta published while the
      // snapshot is being built cannot be missed.
      unsubscribe = subscribe({ symbols, channel, send });

      // Recovery first: replay what was missed, else start from a snapshot.
      const replayed = replaySince(lastEventId, symbols, channel);
      if (replayed && replayed.length) {
        send("market_delta", {
          type: "market_delta",
          sequence: lastEventId,
          timestamp: new Date().toISOString(),
          source: "replay",
          channel,
          tradeDate: null,
          updates: replayed,
        });
      } else {
        send("market_snapshot", snapshotMessage(symbols, channel));
      }

      req.signal.addEventListener("abort", close);

      // Keep proxies from closing an idle stream.
      ping = setInterval(() => send("ping", { ts: Date.now() }), 25_000);
      (ping as unknown as { unref?: () => void })?.unref?.();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
