# Agent project knowledge

Last updated: 2026-12-14. Every fact below was checked in the code or with a live HTTP call on that date.

## Application shape

- Next.js 16 app. Main market database: `data/darisir.db` locally, Turso in production (`TURSO_DATABASE_URL`).
- Chart database: separate store in `src/lib/charting/store.ts`. Engine order: PostgreSQL (`CHART_DATABASE_URL`), then Turso (`CHART_TURSO_DATABASE_URL`), then local `data/chart.db`.
- Chart tables: `symbols`, `ohlcv_daily`, `corporate_actions`, `source_snapshots`, `data_quality`.
- Intraday candles live in the main database table `intraday_candles(symbol, ts, open, high, low, close, volume)`, primary key `(symbol, ts)`.
- Resampled intraday bars (derived from daily bars) live in `data/resampled-intraday.db`, read-only, used only for days with no real minute candles.

## Data path

1. `live-sync.ts` runs every 30 s while the market is open. It fetches MeroLagani, the NEPSE direct API and ShareHub, checks the bars, then writes `stocks`, `live_ohlc`, `stock_daily_ohlcv`, `intraday_candles`, indices and broker rows.
2. `charting/intraday-accumulate.ts` walks every stock and index once per session and upserts 1-minute candles.
3. `charting/udf.ts` serves the chart: daily bars from `ohlcv_daily` plus NEPSE direct, intraday from `intraday_candles` plus the NEPSE tick graph.
4. `app/api/chart/udf/history` is the endpoint the chart component calls.
5. `components/chart/TradingChart.tsx` draws the candles and the volume histogram.

## Rules that must not change

- Dry run is the default for every agent write. Real writes need `AGENT_DRY_RUN=0` and `AGENT_ALLOW_WRITES=1`.
- No schema change without approval.
- No value is invented. A missing volume is `null`, never `0`.
- A closed day never gets a candle.
- The existing collectors keep ownership of their sources. The agent never runs them twice.

## Known limitations

- ShareHub's JSON API is disallowed by its robots.txt (`Disallow: /api/`). The existing app still calls it; that is flagged, not extended.
- NEPSE's public board API answers 401 without a token.
- NEPSE Alpha disallows `/api/*` and `/rest/v1/*`.
- No allowed free source currently gives per-trade volume for the live session. This is the remaining cause of slow volume fill.
