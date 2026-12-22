# NEPSE Dashboard – Real-Time Data Pipeline: Architecture Audit & Implementation Plan

Date: 2026-12-22
Project: Action_Nepse_Combined (Next.js 16, React 19, TypeScript)
Scope of this document: audit only. No code changes are made here. Implementation follows in phases after approval.

## 1. Executive summary

A real-time transport layer already exists in this project. It is not a from-scratch build. The work is to harden, measure, and close gaps, not to invent a new architecture.

Key facts:
- WebSocket server already runs in-process on port 3001 (src/lib/gateway/ws-server.ts), started from src/instrumentation.ts. It is off on Vercel (serverless), where the client falls back to SSE.
- A unified market gateway (src/lib/gateway/market-gateway.ts) reads the app database once, diffs, and publishes only changed fields, with sequence numbers, replay buffer, and snapshot/delta frames.
- A per-symbol candle stream (src/app/api/stream/route.ts) polls the source every 10 s (open) / 60 s (closed) and pushes ticks and candles over SSE.
- The client (src/lib/useMarketStream.ts) shares one connection per symbol set, tries WebSocket first then SSE, restores from IndexedDB cache, and tracks sequence gaps.
- A Web Worker exists (src/lib/workers/analysis.worker.ts) for heavy analysis.
- State management is local component state plus useMarketStream. No global store (zustand/redux) is used. React Query is available but not central.
- The upstream data source (MeroLagani + NEPSE direct + ShareHub verification) is polled, not pushed. Live sync runs every 20 s (src/lib/live-polling.ts). The gateway reads the DB every 10 s (open).

Conclusion on latency: the source cadence is about 10-20 s during market hours. Sub-second updates cannot be produced from this source. The realistic target is propagation latency under 1 s from the moment the source changes to the moment the UI shows it, while keeping the source cadence at 10-20 s. Any claim of sub-second market data would be false for this source.

## 2. Answers to the developer questions

Q1. Is WebSocket already set up on the backend?
Yes. src/lib/gateway/ws-server.ts starts a ws WebSocketServer on port 3001 (base port + 1) inside the running Next.js process. It shares the same gateway state as the SSE route. It is disabled on Vercel (process.env.VERCEL) because there is no long-lived process there.

Q2. Is a WebSocket connection available on the frontend?
Yes. src/lib/useMarketStream.ts opens a WebSocket to the discovered port, falls back to SSE (/api/stream/market) on failure or timeout (4 s), and reconnects with backoff. It also handles visibility changes (closes when hidden, reopens when visible).

Q3. Are Web Workers already set up?
Partially. src/lib/workers/analysis.worker.ts and analysisClient.ts exist for heavy analysis. There is no worker for market-data parsing or indicator computation on the dashboard path. The main thread handles parsing of market frames.

Q4. What is the current update mechanism for dashboard and chart?
- Dashboard: useMarketStream subscribes to the market gateway; frames carry only changed fields (market_delta). State is a Map keyed by symbol; React components read via getRow. Batching happens in useSseTicks (250 ms) for chart ticks.
- Chart: TradingChart uses NepseDatafeed. History is REST (/api/datafeed). Live ticks come from /api/stream (SSE) per symbol, aggregated into 1-min candles. The chart uses lightweight-charts series.update() for the latest bar and series.setData() on history load.

Q5. Does the data source provide real-time updates?
No. The source is polled: live-sync every 20 s, gateway every 10 s (open) / 60 s (closed), chart stream every 10 s. There is no push from MeroLagani/NEPSE. Update frequency is bounded by these intervals.

Q6. Does a binary protocol improve performance?
Possibly, but only marginally here. Frames are small (changed fields only) and already JSON. The bottleneck is the source cadence (10-20 s) and DB read, not serialization. MessagePack or protobuf would add complexity and a dependency without changing the real cadence. Recommendation: keep JSON for now; revisit only if profiling shows serialization as a bottleneck. Do not adopt a binary protocol in the first phases.

Q7. What changes are required in the current architecture?
See section 5 (Implementation Plan). Summary: (a) make the gateway cadence and source polling honest and measured; (b) add a Web Worker for frame parsing and indicator batching on the client; (c) add memoized selectors so only changed rows re-render; (d) verify and (if needed) fix chart incremental update so history is not reloaded on every tick; (e) add end-to-end latency measurement and tests; (f) keep all existing business logic untouched.

## 3. Current architecture (audit)

### 3.1 Backend data flow

1. Source: MeroLagani summary (+ NEPSE direct board + ShareHub verification via dual-source.ts). No push.
2. src/lib/live-sync.ts syncLiveOnce (every 20 s when market open):
   - builds checked daily bars (dual source),
   - writes stocks, daily OHLCV, index, broker summary, intraday candles to the DB,
   - skips the write if the payload hash is unchanged,
   - accumulates intraday ticks every minute.
3. src/lib/market-gateway.ts tickMarketGateway (every 10 s open / 60 s closed):
   - reads getAllStocks() + getOhlcMap() from the DB,
   - diffs against the previous in-memory snapshot,
   - publishes only changed fields as market_delta with a sequence number,
   - keeps a 400-entry replay buffer for gap recovery.
4. src/app/api/stream/market/route.ts exposes the gateway over SSE (snapshot + delta + replay).
5. src/lib/gateway/ws-server.ts exposes the same gateway over WebSocket on port 3001.
6. src/app/api/stream/route.ts is a separate per-symbol candle stream: polls MeroLagani every 10/30/60 s, aggregates 1-min candles in memory, pushes tick/candle/history/movers over SSE.

### 3.2 Frontend data flow

1. src/lib/useMarketStream.ts: one connection per distinct symbol set, shared across components. Transport order: WebSocket (port from /api/gateway/health), then SSE fallback after 4 s timeout. Hydrates from IndexedDB cache on mount. Closes when the tab is hidden.
2. Frame handling: applySnapshot / applyDeltas update a Map in state and emit to listeners. Full-stream clients detect sequence gaps and request a fresh snapshot.
3. src/components/chart/TradingChart.tsx: loads history via REST, subscribes to /api/stream per symbol, updates the latest candle via series.update(), and recomputes indicators on data change.
4. src/lib/useSseTicks.ts: batches ticks per symbol with a 250 ms window before flushing to React state.

### 3.3 What already satisfies the request

- Push-based transport exists (WebSocket + SSE), not pure polling from the browser.
- Only changed fields are published (diff in market-gateway).
- Snapshot then incremental updates, with sequence numbers and replay.
- Automatic reconnection and connection recovery (backoff + visibility handling).
- Partial updates on the dashboard (Map keyed by symbol; components read rows).
- Chart uses incremental series.update() for the latest bar.
- Batching exists (useSseTicks 250 ms; gateway 10 s cadence).
- A Web Worker exists for heavy analysis.
- Memory control: unref timers, bounded replay buffer (400), bounded candle history (500 per symbol), IndexedDB cache with max age.

### 3.4 Gaps and risks (audit findings)

G1. Source cadence is 10-20 s, not sub-second. This is a source limit, not a code bug. Must be stated to users; do not claim faster.

G2. Gateway cadence (10 s open) is faster than live-sync (20 s), so the gateway often re-reads unchanged DB rows. Wasted DB reads; minor. Could align to 20 s or make event-driven.

G3. Two parallel pipelines: the market gateway (dashboard) and the per-symbol candle stream (chart) both poll MeroLagani independently. Double upstream load and two code paths for "live" data. Consolidation would reduce load but is a larger change.

G4. Client frame parsing happens on the main thread. For high-frequency streams this can block rendering. A worker for parsing + indicator batching would help, but the current frequency (10 s) does not require it. Keep as a later, optional hardening step.

G5. No global normalized store. Components that need market rows call useMarketStream or read from local state. React re-render scope depends on each component. Need to verify with profiling that unchanged rows do not re-render. Memoization exists in places (React.memo / useMemo) but is not systematic.

G6. Chart recomputes all indicators on every data change. With 50+ indicators this can be heavy. Incremental indicator update is not implemented; full recompute on new bar. Acceptable for 10 s cadence but a risk if cadence rises.

G7. No end-to-end latency measurement. There is no metric for "source change -> UI paint". Add timing instrumentation.

G8. Vercel (production) has no WebSocket and no long-lived process beyond serverless function lifetime. The gateway tick loop and live-sync polling only run in a long-lived process (non-Vercel). On Vercel, updates depend on on-demand requests and cron. Real-time push is effectively local/dev only unless a separate long-lived host is used. This is an infrastructure limit, not a code fix.

G9. Heartbeat on the WebSocket uses ws.ping() but never sets __alive = false correctly before ping (the code sets state.__alive = false then pings, and the pong handler sets alive = true). This works but is fragile. Also the WebSocket listens on 0.0.0.0, which is fine for local dev but should be restricted in production.

G10. The chart's /api/stream opens a new MeroLagani fetch per connected chart, even for the same symbol. Multiple charts = multiple upstream fetches. Should share one fetch.

## 4. Answers to the developer questions (restated)

Already covered in section 2.

## 5. Implementation plan (phased, minimal, safe)

Rule: do not change backend business logic, APIs, indicators, strategies, or trading logic. Only touch the data transport and rendering path. Each phase ends with typecheck + build + a manual smoke test.

Phase 0 – Baseline measurement (no code behavior change)
- Add a lightweight timing log: source fetch start/end, gateway tick duration, frame send, client apply. Log to console in dev only.
- Record current cadence and latency numbers.
- Deliverable: a short report of measured numbers.

Phase 1 – Make cadence honest and aligned
- Align gateway tick interval to the live-sync interval (20 s open) or make the gateway tick only when live-sync reports a change. Prefer: gateway polls DB at 10 s but skips diff/publish when the live_sync_state hash is unchanged.
- Add a "lastSourceChangeAt" timestamp to the gateway state so clients can show freshness accurately.
- No change to source polling frequency.

Phase 2 – Client render scope (partial updates)
- Audit components that consume useMarketStream. Wrap row-level components in React.memo with a shallow comparator on the specific fields they read.
- Ensure unchanged rows do not trigger re-render (use a selector hook that returns a stable reference per symbol).
- Add a small regression check: render counter in dev.

Phase 3 – Chart incremental update hardening
- Verify that TradingChart does not call setData on every tick. Keep series.update() for the latest bar only.
- Re-run indicators only when a new bar closes, not on every tick, or move indicator recompute to the Web Worker.
- Ensure zoom/pan state is preserved across updates (lightweight-charts already preserves viewport on update; verify).

Phase 4 – Web Worker for frame parsing (optional, only if profiling shows need)
- Move JSON parsing of market frames and indicator batching into analysis.worker.ts (or a new market.worker.ts).
- Main thread receives only the parsed, batched result.
- Keep the worker optional and behind a flag so it can be disabled.

Phase 5 – Shared upstream fetch for charts
- Make /api/stream reuse a single in-process MeroLagani fetch shared across all connected clients for the same symbol, instead of one fetch per client.
- This mirrors what live-sync already does for the board.

Phase 6 – Consolidate the two pipelines (larger, optional)
- Long-term: make the chart consume the market gateway stream (which already carries LTP/volume) plus a separate intraday candle channel, instead of its own MeroLagani poll. This removes duplicate upstream load. Requires careful testing. Defer until phases 1-5 are stable.

Phase 7 – Measurement and tests
- Add tests for: sequence gap replay, reconnection recovery, no full re-render on a single-row change, chart update does not reset viewport.
- Add a latency dashboard (dev only) showing source -> gateway -> client times.

## 6. What will NOT change

- Backend business logic, calculations, indicators, strategies, trading rules.
- Existing APIs (additive only; no breaking changes).
- Database schema (no new tables for this work).
- Authentication, settings, paper trading, consensus.
- The 10-strategy scan, paper trading engine, cron jobs.

## 7. Risks and limits

- Sub-second market data is not possible from the polled source. The honest ceiling is the source cadence (10-20 s). Propagation can be made sub-second.
- On Vercel, true push is not available without a long-lived host. Production users will see SSE-driven updates on request/cron cadence, not continuous push.
- Full indicator recompute on every new bar remains a cost; mitigated by recomputing only on bar close.
- Consolidating the two pipelines (Phase 6) is the highest-risk step and is deferred.

## 8. Success criteria

1. Source change propagates to dashboard in under 1 s (measured).
2. A single stock price change does not re-render the whole dashboard (verified by render counter).
3. Chart updates the latest candle without reloading history or resetting zoom/pan.
4. No duplicate upstream fetches for the same symbol across multiple clients.
5. Reconnection after a dropped connection restores state without a full page reload.
6. Typecheck and build pass after every phase.
7. No regression in existing features (smoke test of dashboard, chart, indicators, strategies, paper trading).

## 9. Recommended next step

Approve Phase 0 (measurement) first. It changes no behavior and gives real numbers to decide how much of phases 1-7 is worth doing. After Phase 0 I will report measured cadence and latency, then propose the smallest set of changes that delivers the biggest improvement.
