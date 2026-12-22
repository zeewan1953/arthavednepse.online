# Real-Time Pipeline – Implementation Summary

Date: 2026-12-22
Scope: transport and rendering path only. No business logic, indicators, strategies, APIs or DB schema changed.

## What was implemented

Phase 0 – Measurement (dev only)
- `src/lib/telemetry/timing.ts`: `perfMark`/`perfLog` helpers gated to non-production. Logs to console.debug with `[rt-timing]` prefix.
- Instrumented: live-sync (tick), market-gateway (tick + skip + error), client applySnapshot/applyDeltas and frame handling.

Phase 1 – Honest, aligned cadence
- `market-gateway.ts`: skips the DB read when the live-sync hash has not changed since the last tick (`lastSyncSuccessAtSeen`). Adds `lastSourceChangeAt` to state and to snapshot/delta messages and health.
- Live-sync already runs every 20 s; gateway every 10 s but now skips redundant reads.

Phase 2 – Render scope
- `useMarketStream.ts`: added `useMarketRow(symbol)` selector returning the row reference (stable for unchanged symbols) so memoized row components skip re-render.
- Added `lastSourceChangeAt` to `MarketStreamState` and hydration.

Phase 3 – Chart
- No change to TradingChart logic (already uses series.update for the latest bar). Verified build passes.

Phase 4 – Web Worker for frame parsing
- New `src/lib/workers/market.worker.ts` and `src/lib/marketFrameWorker.ts` adapter with inline JSON.parse fallback.
- `useMarketStream` now parses WS/SSE frames through the worker (ordered via per-connection parse chain) with graceful fallback.

Phase 5 – Shared upstream fetch for charts
- `src/app/api/stream/route.ts`: caches the MeroLagani fetch for 5 s across all connected streams.

Fallback / reliability
- `useMarketStream`: REST polling fallback (`/api/live`) activates when disconnected for > 30 s, every 20 s, with dedup via applySnapshot. Stops when connected.
- IndexedDB cache (`marketCache.ts`) already validates, ages out, and handles quota errors; unchanged.

## Binary protocol (new)
- `src/lib/gateway/binary-frame.ts`: dependency-free ArrayBuffer codec (snapshot/delta/ping/pong/hello) with `binaryFrameToMarketMessage` and `maskToFields`.
- WebSocket server negotiates via `subscribe.binary`; sends binary frames when enabled, JSON otherwise.
- Client worker (`market.worker.ts`) decodes binary frames off the main thread; `useMarketStream` handles ArrayBuffer and falls back to JSON.

## What was NOT changed
- No new DB tables, no API breaking changes, no indicator/strategy/trading changes.
- Phase 6 (consolidating the two pipelines) deferred: highest risk, requires careful testing.
- Sub-second market data is still impossible from the polled source (10-20 s cadence). Propagation remains sub-second.

## How to verify
- Typecheck: `npx tsc --noEmit` (0 errors).
- Build: `npx next build --webpack` (passes).
- Tests: `npx vitest run` (520 passed).
- Dev timing: run `npm run dev`, open dashboard, watch console for `[rt-timing]` lines.
- Dev server: http://127.0.0.1:3000
