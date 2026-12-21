# Chart Module — Phase 0 Audit & Baseline

Date: 2026-12-16
Module scope: `/chart` page + `/api/chart/udf/*` + charting lib. Dashboard, Broker Analysis and Fundamentals are out of scope.

## 1. Chart library, version, mount

- Library: `lightweight-charts` v5.2.0 (npm). UI is a custom TradingView-style shell on top of it.
- Mount: `src/app/chart/page.tsx` renders `src/components/level/TradingChart.tsx` (client component) inside a `fixed inset-0` container.
- Old chart component `src/components/chart/TradingChart.tsx` still exists but is not rendered. It is kept for rollback.
- Datafeed/adapter: custom UDF-style REST calls to `/api/chart/udf/history`, `/api/chart/udf/symbols`, `/api/chart/udf/config`, `/api/chart/udf/search`, `/api/chart/udf/time`. There is no TradingView UDF JS adapter file; the fetches are inline in `TradingChart.tsx`.
- Chart types: candles, bars, line, area, baseline, heikin ashi.
- Timeframes (supported by backend): `1, 2, 3, 5, 10, 15, 30, 45, 60, 1D, 1W, 1M`. Note: 2h/4h are intentionally not offered (NEPSE session has only two 2h buckets).

## 2. Data flow map

Browser (`TradingChart.tsx`)
  -> `fetch /api/chart/udf/history?symbol=&resolution=&from=&to=&adjust=` (cache: no-store)
  -> Next.js route `src/app/api/chart/udf/history/route.ts` (runtime nodejs, force-dynamic)
       -> rate limit (6000 / 60s per client)
       -> for small frames (1,3,5,15,30,60): Atharva gateway `requestData({dataset:"intraday"})`
       -> else: `buildHistory()` in `src/lib/charting/udf.ts`
            -> `findSymbol()` (chart DB)
            -> daily: `mergedDaily()` = stored `ohlcv_daily` + NEPSE direct API + ShareHub fallback (last 30 days)
            -> intraday: `getIntradayCandles()` + NEPSE security graph, aggregated on session-anchored NPT buckets
            -> index: archived + direct daily
            -> corporate-action adjustment via `getCorporateActions()` + `applyCorporateFactor()`
            -> `cachedJson()` (in-memory Map, 5s TTL, SWR-ish)
  -> DB engine: PostgreSQL if `CHART_DATABASE_URL`, else Turso/libSQL, else local `data/chart.db` (SQLite). `data/darisir.db` is never opened here.
  -> Atharva gateway reads verified stored minutes (read-only scope).

Other chart endpoints: `/api/chart/udf/symbols`, `/config`, `/search`, `/time`, `/api/chart/quotes`, `/symbols`, `/today-snapshot`, `/market-overview`, `/advanced`, `/smart-signals`.

## 3. Feature inventory (regression checklist)

Chart controls (UpperPanel): symbol search, resolution selector, chart type, line width, indicators, alerts, compare, drawings, settings, layouts, fullscreen, screenshot, export CSV, reset, go-to-date, replay.

Indicators (catalog, supported=true): SMA, EMA, WMA, TMA, DMA, VWAP, Supertrend, Ichimoku, Parabolic SAR, ADX, RSI, MACD, Stochastic, CCI, Williams %R, OBV, MFI, CMF, Bollinger Bands, ATR, Keltner, Donchian, Pivot Points, Auto Fib. Unsupported (marked, not rendered): Volume Profile, Standard Deviation, Custom Pine.

Drawing tools: cursor/pan, trend line, horizontal line, rectangle, fib retracement, color picker, magnet, undo/redo, lock.

Other: compare (up to 4 series, normalized), replay, alerts prefill, Adjusted/Unadjusted toggle, chart settings (scale mode, grid, theme, watermark), saved layouts, multi-pane lower indicators.

Three-indicator confirmed BUY/SELL engine: DMA(10,5)+TMA(10)+Supertrend(10,1.1), both directions, duplicate prevention, last (forming) bar dropped for no-repaint.

## 4. Baseline benchmark

Measured on the running dev server (http://127.0.0.1:3121, turbopack, warm DB):

- `/api/chart/udf/history?symbol=NABIL&resolution=1D` (full range): run1 1.446s, run2 0.194s, run3 0.120s. Cold ~1.45s, warm (cached) ~0.12s. Payload size not measured here.
- Build: `next build --webpack` passes (last run). Dev server ready in 0.6s (turbopack).

Not yet measured (need Playwright/Lighthouse, not run in this pass): first-candle time, TTI, zoom/pan FPS, memory over 10 min, mobile viewport, duplicate request count, symbol/timeframe switch time. These are documented as the next measurement step; no fabricated numbers are reported.

## 5. Root cause analysis (code inspection, not guess)

1. Full history fetch on every chart load: `from = isIntraday ? now-60*86400 : 0` for intraday; `from=0` for daily. The whole archive is pulled each time. No visible-range + buffer + pagination on the client.
2. Re-fetch triggered by a 60s `setTick` interval (`useEffect` on `tick`), which re-runs the history effect and re-fetches everything even when nothing changed.
3. No client cache: `fetch(..., { cache: "no-store" })`. No L1 in-memory LRU, no IndexedDB. Every mount/reload hits the network.
4. No request dedup: each symbol/timeframe/compare fetch creates its own promise; no `Map<key, Promise>`.
5. No AbortController reuse across rapid symbol switches beyond the per-effect controller (already present, good).
6. Server cache TTL is only 5s and key includes `getDataVersion()` (a DB aggregate), so it changes on any data write and invalidates everything.
7. Indicators are recomputed on every main-series effect run (full recompute, no incremental/state-carrying), and the effect re-runs on `displayBars`, `indicators`, etc.
8. `setData` is called for every series on every render cycle; no incremental `update()` for live ticks. Live updates come through the 60s full re-fetch, not tick deltas.
9. No WebSocket; live data is polling only.
10. Memory: no window/LRU eviction of bars; whole archive kept in `bars` state and `barsRef`.
11. ChartPilot AI backend agent does not exist yet; Atharva gateway is the data provider. Integration is read-only and already partially wired for small intraday frames.

## 6. UI baseline snapshot

- Existing screenshots in repo root cover chart states (chart-*.png). These are the reference for pixel comparison.
- UI freeze rule applies: no layout/color/font/toolbar/spacing/candle/volume/zoom changes. Any UI touch requires Product Owner approval.

## 7. Supported timeframes

1, 2, 3, 5, 10, 15, 30, 45, 60, 1D, 1W, 1M. Intraday only for stocks (indices have no intraday candles).

## 8. Risks / notes

- Dev server must run with `--webpack` (turbopack previously crashed on `[__metadata_id__]` manifest; currently turbopack dev works but keep --webpack for safety). `Can't resolve 'fs'` warnings from better-sqlite3 are non-fatal.
- `data/darisir.db` is never opened by the chart store.
- DB schema changes require approval; none made in this phase.
- No mock/fabricated data: intraday shows only real candles; missing volume stays null/no_volume.

## Next step

Phase 1 (data contract & accuracy engine) and Phase 2/3 optimizations require approval to proceed. Recommended first concrete, low-risk items:
- Add client L1 cache + in-flight dedup + AbortController on symbol switch (no UI change).
- Add ETag/dataVersion to history route and honor If-None-Match (304).
- Measure full baseline with Playwright before claiming speedups.
