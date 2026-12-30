# Live Socket Audit

Date: 2026-12-28. Read-only.

## 1. Existing design

```
MeroLagani / NEPSE direct ──► live-sync.ts ──┐
ShareHub live graph ──────► intraday-accumulate ┘──► Turso DB (stocks, live_ohlc, intraday_candles, market_live)
                                                            │
                                    market-gateway.ts (read + diff, one tick loop)
                                                            │
                     ┌──────────────────────────────────────┴──────────────────────┐
              SSE /api/stream/market                                   WS ws-server.ts (optional)
                     └──────────────────────────────────────┬──────────────────────┘
                                                    useMarketStream.ts (one shared connection per symbol set)
```

Files: `src/lib/gateway/market-gateway.ts`, `ws-server.ts`, `notify.ts`, `binary-frame.ts`, `src/app/api/stream/market/route.ts`, `src/lib/useMarketStream.ts`, `src/lib/marketCache.ts`.

## 2. What is healthy

- One gateway state for the whole app. Channels `unified`, `merolagani`, `nepsealpha`.
- Snapshot on subscribe, then field-level deltas with a sequence number.
- Reconnect replay from a 400-entry buffer; a gap sends a fresh snapshot.
- Write-triggered tick (25 ms debounce) plus 10 s open / 60 s closed safety timer.
- Client: one connection per symbol set, IndexedDB cache marked `restoredFromCache`, 200 ms render batching, backoff 1→30 s, hidden-tab close, 20 s REST fallback to `/api/live`.
- Binary frames on WS for the unified channel; SSE carries the same JSON shape.

## 3. What is wrong

| Issue | Evidence | Effect |
|---|---|---|
| WebSocket cannot listen on Cloudflare Workers | `ws-server.ts` starts an in-process `ws` server on a port; the deployed runtime is `wrangler`/OpenNext | In production the client gets `ws.running=false` from `/api/gateway/health` and uses SSE. Not a bug, but the "WebSocket" label is misleading |
| Gateway publishes stale rows without a stale flag | gateway reads `stocks`/`live_ohlcv` and the in-process sync status | After 12:26 today the board is still served as the current board; `tradeDate` stays 2026-12-28 but no field says "last update 12:26" |
| Update loop depends on one provider | `live-sync.ts` writes nothing when MeroLagani returns no rows | Socket stays connected and silent. Client shows "Live" because messages keep flowing (ping) but values do not change |
| Client staleness rule uses message age | `STALE_AFTER_MS = 90 s` on `lastMessageAt` | A silent but connected socket keeps pings, so age stays low while prices are old → false "Live" |
| `/api/live` still exists as a second path | `useLive.ts` mirrors the socket, but pages that call it directly fetch | Duplicate reads of the same board for no reason |
| No measured latency | only `perfMark` in the gateway tick, not persisted | Cannot report provider→UI latency today |

## 4. Root problem for "live is slow"

The live path is not slow because of the socket. It is slow because a sync run takes 40–97 s (ShareHub verification for ~300 symbols), and the board only changes when a run finishes. Measured runs today: 5.2 s, 41 s, 46 s, 57 s, 68 s, 87 s, 97 s. With the 2-minute cron and a failing provider, the visible update rate is minutes, not seconds.

## 5. Fix direction (no new socket)

1. Split the cheap live board (MeroLagani/NEPSE direct, 1–3 s) from the expensive verification (ShareHub, rotating sample).
2. Fail over inside `live-sync`: if MeroLagani is empty, use the NEPSE direct board and mark `source=nepse-direct` for that tick.
3. Add `valuesUpdatedAt` and `stale` to gateway messages, and make the client judge staleness by that value, not by ping age.
4. Keep SSE as the production transport. Do not build a second socket.
