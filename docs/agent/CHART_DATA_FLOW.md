# Chart data flow

```
source (MeroLagani / NEPSE / ShareHub)
  -> live-sync.ts (30 s tick, market open only)
  -> validation (dual-source.ts: OHLC checks, cross-source check)
  -> main DB: stock_daily_ohlcv, intraday_candles, stocks, live_ohlc
  -> charting/udf.ts (daily merge, intraday aggregation, session buckets)
  -> /api/chart/udf/history
  -> TradingChart.tsx (candles + volume histogram)
```

## Timeframes

- Daily, weekly, monthly: built from `ohlcv_daily` plus the NEPSE direct history.
- 1, 2, 3, 5, 10, 15, 30, 45, 60 minutes: built from `intraday_candles` plus today's tick graph.
- 2h and 4h are not offered: the 4-hour session has too few buckets to prove correctness.

## Loading behaviour today

- The chart fetches `/api/chart/udf/history` with `cache: "no-store"`.
- While a request is in flight the component keeps its previous bars; it does not blank the chart.
- If the request fails, the previous bars stay and the status shows the error.
- No demo or placeholder candles are drawn.

## Where to look when the chart is slow or empty

1. `/api/agent/status` — agent health, worker heartbeat.
2. `/api/chart/market-overview` — data status summary.
3. `data/quality` rows — rejected bars and their reasons.
4. `intraday_candles` for the symbol and today — is the session present?
5. `source_snapshots` — raw payload of the last accepted fetch.
